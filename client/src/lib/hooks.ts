import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "./api";
import type { Child, Me, Status } from "./types";

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/api/me"), staleTime: 30_000 });

export const useChildren = (enabled = true) =>
  useQuery({ queryKey: ["children"], queryFn: async () => (await api.get<{ children: Child[] }>("/api/children")).children, enabled });

export const useStatus = () => useQuery({ queryKey: ["status"], queryFn: () => api.get<Status>("/api/status"), staleTime: 5 * 60_000 });

/** Sets the document title (and announces page changes for screen readers via <title>). */
export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} — احتواء` : "احتواء — وقت مشترك يصنع ذكريات تدوم";
  }, [title]);
}
