"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode
} from "react";
import { apiRequest } from "./api";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: "BUYER" | "SELLER" | "ADMIN";
  avatarUrl?: string | null;
  bio?: string | null;
  phone?: string | null;
  isVerified: boolean;
  createdAt: string;
};

type AuthResponse = {
  success: boolean;
  accessToken: string;
  user: AuthUser;
};

type AuthContextType = {
  user: AuthUser | null;
  accessToken: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshAccessToken: () => Promise<string>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Share one refresh request across simultaneous provider effects.
let refreshRequest: Promise<{ success: boolean; accessToken: string }> | null = null;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadUser = useCallback(async (token: string) => {
    const result = await apiRequest<{ success: boolean; user: AuthUser }>(
      "/auth/me",
      { method: "GET" },
      token
    );

    setAccessToken(token);
    setUser(result.user);
  }, []);

  const refreshAccessToken = useCallback(async () => {
    const result = await apiRequest<{ success: boolean; accessToken: string }>(
      "/auth/refresh",
      { method: "POST" }
    );
    await loadUser(result.accessToken);
    return result.accessToken;
  }, [loadUser]);

  const restoreSession = useCallback(async () => {
    let request = refreshRequest;

    if (!request) {
      request = apiRequest<{ success: boolean; accessToken: string }>(
        "/auth/refresh",
        { method: "POST" }
      );
      refreshRequest = request;
    }

    try {
      const result = await request;
      await loadUser(result.accessToken);
    } catch {
      setAccessToken(null);
      setUser(null);
    } finally {
      if (refreshRequest === request) {
        refreshRequest = null;
      }
      setLoading(false);
    }
  }, [loadUser]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void restoreSession(); });
    return () => { active = false; };
  }, [restoreSession]);

  async function login(email: string, password: string) {
    const result = await apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password })
    });

    setAccessToken(result.accessToken);
    setUser(result.user);
  }

  async function register(name: string, email: string, password: string) {
    const result = await apiRequest<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password })
    });

    setAccessToken(result.accessToken);
    setUser(result.user);
  }

  async function logout() {
    try {
      await apiRequest("/auth/logout", { method: "POST" });
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }

  return (
    <AuthContext.Provider
      value={{ user, accessToken, loading, login, register, logout, refreshAccessToken }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }

  return context;
}

