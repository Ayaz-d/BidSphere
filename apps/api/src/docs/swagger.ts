export const swaggerDocument = {
  openapi: "3.0.3",
  info: {
    title: "BidSphere API",
    version: "1.0.0",
    description: "API documentation for the BidSphere online auction marketplace."
  },
  servers: [
    {
      url: "http://localhost:4000",
      description: "Local development server"
    }
  ],
  tags: [
    { name: "Health", description: "API and database health checks" }
  ],
  paths: {
    "/api/health": {
      get: {
        tags: ["Health"],
        summary: "Check API health",
        responses: {
          "200": {
            description: "API is healthy"
          }
        }
      }
    },
    "/api/health/database": {
      get: {
        tags: ["Health"],
        summary: "Check database connectivity",
        responses: {
          "200": { description: "Database connected" },
          "503": { description: "Database unavailable" }
        }
      }
    }
  }
};
