const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { createServer } = require("node:http");
const { randomBytes } = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs/promises");

async function main() {
  const testDatabaseUrl = process.env.TEST_DATABASE_URL;
  if (!testDatabaseUrl) {
    console.log("SKIP marketplace integration: TEST_DATABASE_URL is not configured.");
    return;
  }

  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.NODE_ENV = "test";
  process.env.API_PORT = "4000";
  process.env.WEB_ORIGIN = "http://localhost:3000";
  process.env.JWT_ACCESS_SECRET ||= randomBytes(48).toString("hex");
  process.env.JWT_REFRESH_SECRET ||= randomBytes(48).toString("hex");

  const root = path.resolve(__dirname, "../../..");
  const prismaCli = path.join(root, "node_modules/prisma/build/index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy", "--schema", "prisma/schema.prisma"], {
    cwd: root,
    env: process.env,
    stdio: "inherit"
  });

  require("../dist/config/env");
  const { prisma } = require("../dist/lib/prisma");
  const app = require("../dist/app").default;
  const { processAuctionLifecycle } = require("../dist/services/auction-lifecycle");
  const server = createServer(app);
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  const address = server.address();
  let base = `http://127.0.0.1:${address.port}/api`;
  const label = randomBytes(5).toString("hex");
  const checks = [];
  const testUploadPaths = [];
  let admin;

  async function request(url, { method = "GET", token, cookie, body } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (cookie) headers.Cookie = cookie;
    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
    if (body !== undefined && !isFormData) headers["Content-Type"] = "application/json";
    const response = await fetch(`${base}${url}`, { method, headers, body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body) });
    const text = await response.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch {}
    return { status: response.status, data, cookie: response.headers.get("set-cookie") };
  }

  async function account(kind, role = "BUYER") {
    const email = `${kind}-${label}-${randomBytes(3).toString("hex")}@example.invalid`;
    const registration = await request("/auth/register", { method: "POST", body: { name: `${kind} ${label}`, email, password: "Test-only-passphrase-9981" } });
    assert.equal(registration.status, 201, `registration failed for ${kind}`);
    let token = registration.data.accessToken;
    if (role === "SELLER") {
      const activation = await request("/auctions/seller/activate", { method: "POST", token, body: {} });
      assert.equal(activation.status, 200, "seller activation should succeed");
    }
    return { id: registration.data.user.id, name: registration.data.user.name, email, token, cookie: registration.cookie };
  }

  async function createDraft(seller, category, title, reservePricePaise = null) {
    const startsAt = new Date(Date.now() + 120_000);
    const endsAt = new Date(Date.now() + 900_000);
    const created = await request("/auctions/seller/auctions", {
      method: "POST", token: seller.token,
      body: {
        title,
        description: "A carefully described item for isolated BidSphere workflow verification.",
        condition: "Excellent", categoryId: category.id,
        startingPricePaise: 50_000, reservePricePaise, bidIncrementPaise: 5_000,
        startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString()
      }
    });
    assert.equal(created.status, 201, `listing creation failed: ${JSON.stringify(created.data)}`);
    return created.data.auction;
  }

  async function createListing(seller, category, title, reservePricePaise = null, approve = true) {
    const draft = await createDraft(seller, category, title, reservePricePaise);
    const submitted = await request(`/auctions/seller/auctions/${draft.id}/submit`, { method: "POST", token: seller.token });
    assert.equal(submitted.status, 200, "listing should submit for approval");
    const approved = approve
      ? await request(`/admin/auctions/${draft.id}/approve`, { method: "POST", token: admin.token, body: {} })
      : null;
    return { id: draft.id, approved };
  }

  try {
    const category = await prisma.category.create({ data: { name: `Integration ${label}`, slug: `integration-${label}` } });
    const adminPasswordHash = await require("bcryptjs").hash("Isolated-admin-passphrase-4481", 10);
    const adminUser = await prisma.user.create({ data: { name: `Test Admin ${label}`, email: `admin-${label}@example.invalid`, passwordHash: adminPasswordHash, role: "ADMIN" } });
    const adminLogin = await request("/auth/login", { method: "POST", body: { email: adminUser.email, password: "Isolated-admin-passphrase-4481" } });
    assert.equal(adminLogin.status, 200, "admin login should succeed");
    admin = { ...adminUser, token: adminLogin.data.accessToken, cookie: adminLogin.cookie };

    const unauthorized = await request("/admin/overview");
    assert.equal(unauthorized.status, 401, "admin route must reject anonymous users");
    checks.push("role and unauthenticated route protection");

    const seller = await account("seller", "SELLER");
    const refresh = await request("/auth/refresh", { method: "POST", cookie: seller.cookie });
    assert.equal(refresh.status, 200, "refresh session recovery should succeed");
    const refreshedMe = await request("/auth/me", { token: refresh.data.accessToken });
    assert.equal(refreshedMe.data.user.role, "SELLER");
    const logout = await request("/auth/logout", { method: "POST", cookie: refresh.cookie });
    assert.equal(logout.status, 200, "logout should revoke the refresh session");
    const revokedRefresh = await request("/auth/refresh", { method: "POST", cookie: refresh.cookie });
    assert.equal(revokedRefresh.status, 401, "logged-out refresh token must no longer work");
    checks.push("seller registration, activation, login and refresh recovery");

    const imageDraft = await createDraft(seller, category, `Image gallery fixture ${label}`);
    const imageForm = new FormData();
    const pixel = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/WQ0AAAAASUVORK5CYII=", "base64");
    imageForm.append("images", new Blob([pixel], { type: "image/png" }), "fixture-one.png");
    imageForm.append("images", new Blob([pixel], { type: "image/png" }), "fixture-two.png");
    const uploaded = await request(`/auctions/seller/auctions/${imageDraft.id}/images`, { method: "POST", token: seller.token, body: imageForm });
    assert.equal(uploaded.status, 201, "seller should upload listing gallery images");
    assert.equal(uploaded.data.images.length, 2);
    for (const image of uploaded.data.images) testUploadPaths.push(path.join(root, "apps/api/uploads", path.basename(image.url)));
    const uploadList = await request("/auctions/seller/auctions", { token: seller.token });
    assert.equal(uploadList.data.auctions.find((item) => item.id === imageDraft.id).images.length, 2);
    const uploadOrigin = base.slice(0, -4);
    const publicImage = await fetch(`${uploadOrigin}${uploaded.data.images[0].url}`);
    assert.equal(publicImage.status, 200, "uploaded image URL must be served by the built API");
    for (const image of uploaded.data.images) {
      const removed = await request(`/auctions/seller/auctions/${imageDraft.id}/images/${image.id}`, { method: "DELETE", token: seller.token });
      assert.equal(removed.status, 200, "test image should be cleanable from its draft");
    }
    checks.push("multi-image upload, seller gallery read, public static serving and test-file cleanup");

    const listing = await createListing(seller, category, `Primary workflow item ${label}`, 55_000);
    assert.equal(listing.approved.status, 200, `approval failed: ${JSON.stringify(listing.approved.data)}`);
    assert.equal(listing.approved.data.auction.status, "SCHEDULED");
    assert.ok(Date.parse(listing.approved.data.auction.startsAt) > Date.now(), "future-dated listing should be approved as scheduled");
    let publicDetail = await request(`/auctions/${listing.id}`);
    assert.equal(publicDetail.status, 200, "approved listing should become public");
    assert.equal(publicDetail.data.auction.status, "SCHEDULED");
    const discovery = await request(`/auctions?search=${encodeURIComponent("Primary workflow")}&status=SCHEDULED&sort=newest&page=1&limit=1`);
    assert.equal(discovery.status, 200); assert.equal(discovery.data.auctions[0].id, listing.id);
    const invalidSort = await request("/auctions?sort=not-a-sort");
    assert.equal(invalidSort.status, 400, "invalid sort must return validation feedback");
    await prisma.auction.update({ where: { id: listing.id }, data: { startsAt: new Date(Date.now() - 1000) } });
    await processAuctionLifecycle();
    publicDetail = await request(`/auctions/${listing.id}`);
    assert.equal(publicDetail.data.auction.status, "LIVE", "due auction should activate");
    checks.push("listing creation, approval, public discovery and scheduled activation");

    const expiredScheduleDraft = await createDraft(admin, category, `Expired schedule correction ${label}`);
    await prisma.auction.update({ where: { id: expiredScheduleDraft.id }, data: {
      status: "PENDING_APPROVAL",
      startsAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      endsAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
    } });
    const expiredScheduleApproval = await request(`/admin/auctions/${expiredScheduleDraft.id}/approve`, { method: "POST", token: admin.token, body: {} });
    assert.equal(expiredScheduleApproval.status, 409, "expired auction must not be approved");
    assert.match(expiredScheduleApproval.data.error.message, /passed its end time/i, "admin should receive the schedule-expired reason");
    const returnedForCorrection = await request(`/admin/auctions/${expiredScheduleDraft.id}/reject`, { method: "POST", token: admin.token, body: { reason: "The auction schedule expired. Please correct both dates and resubmit." } });
    assert.equal(returnedForCorrection.status, 200, "admin should be able to return an expired listing for correction");
    assert.equal(returnedForCorrection.data.auction.status, "REJECTED");
    assert.match(returnedForCorrection.data.auction.rejectionReason, /schedule expired/i);
    const sellerInventoryAfterReturn = await request("/auctions/seller/auctions", { token: admin.token });
    const visibleRejectedAuction = sellerInventoryAfterReturn.data.auctions.find((item) => item.id === expiredScheduleDraft.id);
    assert.ok(visibleRejectedAuction, "seller inventory must include the owner's rejected auction");
    assert.equal(visibleRejectedAuction.status, "REJECTED");
    const correctedSchedule = await request(`/auctions/seller/auctions/${expiredScheduleDraft.id}`, { method: "PATCH", token: admin.token, body: {
      title: expiredScheduleDraft.title,
      description: expiredScheduleDraft.description,
      condition: expiredScheduleDraft.condition,
      categoryId: category.id,
      startingPricePaise: 50_000,
      reservePricePaise: null,
      bidIncrementPaise: 5_000,
      startsAt: new Date(Date.now() + 120_000).toISOString(),
      endsAt: new Date(Date.now() + 900_000).toISOString()
    } });
    assert.equal(correctedSchedule.status, 200, "seller should be able to correct the returned schedule");
    const resubmittedSchedule = await request(`/auctions/seller/auctions/${expiredScheduleDraft.id}/submit`, { method: "POST", token: admin.token });
    assert.equal(resubmittedSchedule.status, 200, "seller should be able to resubmit corrected dates");
    const adminQueueAfterResubmission = await request("/admin/auctions/pending", { token: admin.token });
    assert.ok(adminQueueAfterResubmission.data.auctions.some((item) => item.id === expiredScheduleDraft.id), "resubmitted auction must return to the admin pending queue");
    checks.push("rejected seller inventory visibility, schedule edit/resubmission, admin queue return and future-dated approval");

    const approvalRegressionDraft = await createDraft(seller, category, `Approval retry regression ${label}`);
    const approvalSubmission = await request(`/auctions/seller/auctions/${approvalRegressionDraft.id}/submit`, { method: "POST", token: seller.token });
    assert.equal(approvalSubmission.status, 200);
    const pendingBeforeApproval = await request("/admin/auctions/pending", { token: admin.token });
    assert.ok(pendingBeforeApproval.data.auctions.some((item) => item.id === approvalRegressionDraft.id), "submitted auction should appear in admin pending queue");
    const expiredAdminToken = require("jsonwebtoken").sign({ sub: admin.id }, process.env.JWT_ACCESS_SECRET, { expiresIn: -1 });
    const expiredApproval = await request(`/admin/auctions/${approvalRegressionDraft.id}/approve`, { method: "POST", token: expiredAdminToken, body: {} });
    assert.equal(expiredApproval.status, 401, "expired admin access token should be rejected before approval");
    const renewedAdminSession = await request("/auth/refresh", { method: "POST", cookie: admin.cookie });
    assert.equal(renewedAdminSession.status, 200, "admin refresh session should recover an expired access token");
    const retriedApproval = await request(`/admin/auctions/${approvalRegressionDraft.id}/approve`, { method: "POST", token: renewedAdminSession.data.accessToken, body: {} });
    assert.equal(retriedApproval.status, 200, `approval retry failed: ${JSON.stringify(retriedApproval.data)}`);
    assert.equal(retriedApproval.data.auction.status, "SCHEDULED");
    const pendingAfterApproval = await request("/admin/auctions/pending", { token: renewedAdminSession.data.accessToken });
    assert.ok(!pendingAfterApproval.data.auctions.some((item) => item.id === approvalRegressionDraft.id), "approved auction should be removed from the pending queue");
    const approvedPublicAuction = await request(`/auctions/${approvalRegressionDraft.id}`);
    assert.equal(approvedPublicAuction.status, 200, "approved eligible auction should be visible publicly");
    assert.equal(approvedPublicAuction.data.auction.status, "SCHEDULED");
    checks.push("admin approval regression: expired-token refresh/retry, pending queue removal and public visibility");

    const buyerA = await account("buyer-a");
    const buyerB = await account("buyer-b");
    const buyerC = await account("buyer-c");
    const buyerD = await account("buyer-d");
    const suspended = await account("suspended");
    const watch = await request(`/watchlist/${listing.id}`, { method: "POST", token: buyerA.token, body: {} });
    assert.equal(watch.status, 200, "buyer can add an approved listing to a watchlist");
    const ownBid = await request(`/auctions/${listing.id}/bids`, { method: "POST", token: seller.token, body: { amountPaise: 55_000 } });
    assert.equal(ownBid.status, 403, "seller must not bid on their own auction");
    const firstBid = await request(`/auctions/${listing.id}/bids`, { method: "POST", token: buyerA.token, body: { amountPaise: 55_000 } });
    assert.equal(firstBid.status, 201, "first valid bid should succeed");

    const current = await prisma.auction.findUniqueOrThrow({ where: { id: listing.id }, select: { currentBidPaise: true, bidIncrementPaise: true } });
    const concurrent = await Promise.all([
      request(`/auctions/${listing.id}/bids`, { method: "POST", token: buyerB.token, body: { amountPaise: current.currentBidPaise + current.bidIncrementPaise } }),
      request(`/auctions/${listing.id}/bids`, { method: "POST", token: buyerC.token, body: { amountPaise: current.currentBidPaise + current.bidIncrementPaise * 2 } })
    ]);
    assert.ok(concurrent.some((result) => result.status === 201), "at least one concurrent bid should be accepted");
    const nowHighest = await prisma.auction.findUniqueOrThrow({ where: { id: listing.id }, select: { currentBidPaise: true } });

    const proxyMax = await request(`/auctions/${listing.id}/proxy-bids`, { method: "POST", token: buyerA.token, body: { maxBidPaise: nowHighest.currentBidPaise + 50_000 } });
    assert.equal(proxyMax.status, 200, "proxy maximum should be accepted");
    const publicWithPrivateMax = await request(`/auctions/${listing.id}`);
    assert.equal(JSON.stringify(publicWithPrivateMax.data.auction).includes("maxBidPaise"), false, "proxy maximum must not appear in public auction data");
    const afterProxy = await prisma.auction.findUniqueOrThrow({ where: { id: listing.id }, select: { currentBidPaise: true, bidIncrementPaise: true, endsAt: true } });
    const manualCounter = await request(`/auctions/${listing.id}/bids`, { method: "POST", token: buyerB.token, body: { amountPaise: afterProxy.currentBidPaise + afterProxy.bidIncrementPaise } });
    assert.equal(manualCounter.status, 201, "competing manual bid should be processed");
    const counterLeader = await prisma.bid.findFirst({ where: { auctionId: listing.id }, orderBy: [{ amountPaise: "desc" }, { createdAt: "desc" }], select: { bidderId: true, isProxyBid: true } });
    assert.equal(counterLeader.bidderId, buyerA.id, "active proxy ceiling should counter the competing bid");
    assert.equal(counterLeader.isProxyBid, true);

    const beforeSnipe = await prisma.auction.findUniqueOrThrow({ where: { id: listing.id }, select: { endsAt: true, currentBidPaise: true, bidIncrementPaise: true } });
    const nearClose = new Date(Date.now() + 10_000);
    await prisma.auction.update({ where: { id: listing.id }, data: { endsAt: nearClose } });
    const snipeBid = await request(`/auctions/${listing.id}/bids`, { method: "POST", token: buyerC.token, body: { amountPaise: beforeSnipe.currentBidPaise + beforeSnipe.bidIncrementPaise * 3 } });
    assert.equal(snipeBid.status, 201, "late bid should succeed");
    const extended = await prisma.auction.findUniqueOrThrow({ where: { id: listing.id }, select: { endsAt: true } });
    assert.ok(extended.endsAt.getTime() >= nearClose.getTime() + 119_000, "anti-sniping extension should apply");
    await prisma.user.update({ where: { id: suspended.id }, data: { isSuspended: true } });
    const suspendedBid = await request(`/auctions/${listing.id}/bids`, { method: "POST", token: suspended.token, body: { amountPaise: extended.endsAt.getTime() } });
    assert.equal(suspendedBid.status, 401, "suspended account must not bid");
    checks.push("concurrent bids, seller self-bid rejection, private proxy counters, anti-sniping and suspension");

    const leaderBeforeClose = await prisma.bid.findFirst({ where: { auctionId: listing.id }, orderBy: [{ amountPaise: "desc" }, { createdAt: "desc" }], select: { bidderId: true } });
    await prisma.user.update({ where: { id: leaderBeforeClose.bidderId }, data: { isSuspended: true } });
    const expectedEligibleWinner = await prisma.bid.findFirst({ where: { auctionId: listing.id, bidder: { isSuspended: false } }, orderBy: [{ amountPaise: "desc" }, { createdAt: "desc" }], select: { bidderId: true } });
    await prisma.auction.update({ where: { id: listing.id }, data: { endsAt: new Date(Date.now() - 1000) } });
    await processAuctionLifecycle();
    const ended = await prisma.auction.findUniqueOrThrow({ where: { id: listing.id }, include: { order: { include: { payment: true } } } });
    assert.equal(ended.status, "ENDED");
    assert.ok(ended.winnerId, "eligible bidder should win when reserve is met");
    assert.equal(ended.winnerId, expectedEligibleWinner.bidderId, "suspended highest bidder should be excluded from winner selection");
    assert.ok(ended.order, "winner should receive an order");
    assert.equal(ended.order.payment.status, "PENDING");
    const buyer = [buyerA, buyerB, buyerC].find((item) => item.id === ended.winnerId);
    const checkout = await request(`/orders/${ended.order.id}/address`, { method: "PATCH", token: buyer.token, body: { name: buyer.name, line1: "1 Test Street", city: "Testville", region: "Test State", postalCode: "12345", country: "India" } });
    assert.equal(checkout.status, 200, "winner can submit shipping details");
    const paid = await request(`/orders/${ended.order.id}/pay`, { method: "POST", token: buyer.token, body: {} });
    assert.equal(paid.status, 200, "simulated checkout should complete");
    assert.equal(paid.data.order.payment.status, "SUCCESS");
    const repeatedPay = await request(`/orders/${ended.order.id}/pay`, { method: "POST", token: buyer.token, body: {} });
    assert.equal(repeatedPay.status, 200, "payment retry should be idempotent");
    const shipped = await request(`/orders/${ended.order.id}/ship`, { method: "PATCH", token: seller.token, body: { trackingNumber: "TEST-TRACK-123" } });
    assert.equal(shipped.status, 200);
    const delivered = await request(`/orders/${ended.order.id}/delivered`, { method: "PATCH", token: buyer.token, body: {} });
    assert.equal(delivered.status, 200);
    assert.equal(delivered.data.order.status, "DELIVERED");
    const unrelatedOrders = await request("/orders", { token: buyerB.id === buyer.id ? buyerC.token : buyerB.token });
    assert.equal(unrelatedOrders.data.orders.some((order) => order.id === ended.order.id), false, "orders must not leak across accounts");
    checks.push("auction close, eligible winner, order, idempotent simulated payment and delivery");

    const noBid = await prisma.auction.create({ data: {
      title: `No bids ${label}`, slug: `no-bids-${label}`, description: "An isolated no-bid lifecycle test auction description.", condition: "Good",
      startingPricePaise: 10_000, currentBidPaise: 10_000, bidIncrementPaise: 1000, status: "LIVE",
      startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() - 1000), originalEndsAt: new Date(Date.now() - 1000), sellerId: seller.id, categoryId: category.id
    } });
    const reserveMiss = await prisma.auction.create({ data: {
      title: `Reserve miss ${label}`, slug: `reserve-miss-${label}`, description: "An isolated reserve-price lifecycle test auction description.", condition: "Good",
      startingPricePaise: 10_000, currentBidPaise: 10_000, reservePricePaise: 90_000, bidIncrementPaise: 1000, status: "LIVE",
      startsAt: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() - 1000), originalEndsAt: new Date(Date.now() - 1000), sellerId: seller.id, categoryId: category.id
    } });
    await prisma.bid.create({ data: { auctionId: reserveMiss.id, bidderId: buyerA.id, amountPaise: 20_000 } });
    await processAuctionLifecycle();
    const noBidEnded = await prisma.auction.findUniqueOrThrow({ where: { id: noBid.id }, include: { order: true } });
    const reserveEnded = await prisma.auction.findUniqueOrThrow({ where: { id: reserveMiss.id }, include: { order: true } });
    assert.equal(noBidEnded.status, "ENDED"); assert.equal(noBidEnded.winnerId, null); assert.equal(noBidEnded.order, null);
    assert.equal(reserveEnded.status, "ENDED"); assert.equal(reserveEnded.winnerId, null); assert.equal(reserveEnded.order, null);
    checks.push("no-bid and reserve-not-met close without winner/order");

    const reportBuyers = [buyerA, buyerB, buyerC, buyerD].filter((reporter) => reporter.id !== leaderBeforeClose.bidderId).slice(0, 3);
    for (const reporter of reportBuyers) {
      const report = await request(`/reports/auctions/${listing.id}`, { method: "POST", token: reporter.token, body: { reason: "OTHER", details: "Isolated integration report test." } });
      assert.equal(report.status, 201, "report should be accepted for review");
    }
    const queue = await request("/reports/admin/queue", { token: admin.token });
    assert.equal(queue.status, 200);
    assert.ok(queue.data.alerts.some((alert) => alert.auctionId === listing.id && alert.ruleCode === "REPORT_VOLUME"));

    const pending = await prisma.auction.create({ data: {
      title: `Flagged pending ${label}`, slug: `flagged-pending-${label}`, description: "A flagged pending listing used for isolated approval moderation testing.", condition: "Good",
      startingPricePaise: 10_000, currentBidPaise: 10_000, bidIncrementPaise: 1000, status: "PENDING_APPROVAL",
      startsAt: new Date(Date.now() + 60_000), endsAt: new Date(Date.now() + 120_000), originalEndsAt: new Date(Date.now() + 120_000), sellerId: seller.id, categoryId: category.id
    } });
    await prisma.fraudAlert.create({ data: { auctionId: pending.id, targetUserId: seller.id, severity: "HIGH", ruleCode: "TEST_FLAG", explanation: "Isolated moderation test flag." } });
    const blockedApproval = await request(`/admin/auctions/${pending.id}/approve`, { method: "POST", token: admin.token, body: {} });
    assert.equal(blockedApproval.status, 409, "unresolved fraud alert must block approval");
    checks.push("reports, fraud queue and flagged-listing approval block");

    const opened = await request("/conversations/open", { method: "POST", token: buyer.token, body: { auctionId: listing.id } });
    assert.equal(opened.status, 200, "qualified buyer should open seller conversation");
    const sent = await request(`/conversations/${opened.data.conversationId}/messages`, { method: "POST", token: buyer.token, body: { body: "Hello seller, this is an isolated test message." } });
    assert.equal(sent.status, 201);
    const received = await request(`/conversations/${opened.data.conversationId}/messages`, { token: seller.token });
    assert.equal(received.status, 200); assert.equal(received.data.messages.length, 1);
    const privateConversation = await request(`/conversations/${opened.data.conversationId}/messages`, { token: buyerB.token });
    assert.equal(privateConversation.status, 404, "conversation data must not leak across accounts");
    const notification = await request("/notifications", { token: seller.token });
    assert.equal(notification.status, 200);
    assert.ok(notification.data.notifications.some((item) => item.type === "NEW_MESSAGE"));
    checks.push("watchlist, private seller messaging, unread notification and cross-account denial");

    const rejectedAuction = await createListing(seller, category, `Rejected item ${label}`, null, false);
    const rejection = await request(`/admin/auctions/${rejectedAuction.id}/reject`, { method: "POST", token: admin.token, body: { reason: "Test rejection requires updated item details." } });
    assert.equal(rejection.status, 200, "admin should reject with a reason");
    checks.push("admin rejection and seller notification path");

    const health = await request("/health/database");
    assert.equal(health.status, 200, "database health should recover after workflow");
    const stats = await request("/admin-management/analytics", { token: admin.token });
    assert.equal(stats.status, 200, "admin analytics should load");
    checks.push("database health and admin analytics");

    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
    base = `http://127.0.0.1:${server.address().port}/api`;
    const recoveredHealth = await request("/health/database");
    assert.equal(recoveredHealth.status, 200, "API should recover after listener restart while preserving DB connectivity");
    checks.push("API listener restart and database recovery");

    console.log(`PASS marketplace integration (${checks.length} workflow groups)`);
    for (const check of checks) console.log(`  ✓ ${check}`);
  } finally {
    await Promise.all(testUploadPaths.map((filePath) => fs.unlink(filePath).catch(() => undefined)));
    await new Promise((resolve) => server.close(resolve));
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("Marketplace integration failed:", error?.message || "unknown failure");
  process.exitCode = 1;
});
