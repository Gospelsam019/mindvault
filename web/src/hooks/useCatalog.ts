import { useCallback, useEffect, useRef, useState } from "react";
import { useAsync } from "./useAsync.js";
import { fetchCatalogWithCache } from "../lib/catalogCache.js";
import type { CatalogFilters } from "../api/resources.js";

type CatalogPage<T> = {
  data: T[];
  nextCursor?: string | null;
  hasMore?: boolean;
};

function getResourceId(item: unknown): string | number | undefined {
  if (item && typeof item === "object" && "id" in item) {
    const id = (item as { id?: unknown }).id;
    if (typeof id === "string" || typeof id === "number") return id;
  }
  return undefined;
}

function dedupeById<T>(items: T[]): T[] {
  const seen = new Set<string | number>();
  const result: T[] = [];
  for (const item of items) {
    const id = getResourceId(item);
    if (id === undefined) {
      result.push(item);
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(item);
  }
  return result;
}

export function useCatalog<T>(filters: CatalogFilters) {
  const [stale, setStale] = useState(false);
  const [syncedAt, setSyncedAt] = useState<Date | null>(null);
  const [items, setItems] = useState<T[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<unknown>(null);
  const requestIdRef = useRef(0);

  const asyncState = useAsync<T[]>(
    async (_signal) => {
      const requestId = ++requestIdRef.current;
      setLoadingMore(false);
      setLoadMoreError(null);
      const result = await fetchCatalogWithCache(filters);
      if (requestId !== requestIdRef.current) return result.data as T[];
    async (signal) => {
      const result = await fetchCatalogWithCache(filters, { signal });
      if (signal.aborted) return result.data as T[];
      setStale(result.stale);
      setSyncedAt(result.syncedAt);
      const page = result.data as unknown as CatalogPage<T> | T[];
      const pageItems = Array.isArray(page) ? page : page.data ?? [];
      const cursor = Array.isArray(page) ? null : page.nextCursor ?? null;
      const more = Array.isArray(page)
        ? false
        : page.hasMore ?? Boolean(cursor);
      setItems(dedupeById(pageItems));
      setNextCursor(cursor);
      setHasMore(more);
      return pageItems;
    },
    [filters],
  );

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    const requestId = requestIdRef.current;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const result = await fetchCatalogWithCache({
        ...filters,
        cursor: nextCursor ?? undefined,
      } as CatalogFilters);
      if (requestId !== requestIdRef.current) return;
      setStale(result.stale);
      setSyncedAt(result.syncedAt);
      const page = result.data as unknown as CatalogPage<T> | T[];
      const pageItems = Array.isArray(page) ? page : page.data ?? [];
      const cursor = Array.isArray(page) ? null : page.nextCursor ?? null;
      const more = Array.isArray(page)
        ? false
        : page.hasMore ?? Boolean(cursor);
      setItems((prev) => dedupeById([...prev, ...pageItems]));
      setNextCursor(cursor);
      setHasMore(more);
    } catch (error) {
      if (requestId === requestIdRef.current) setLoadMoreError(error);
    } finally {
      if (requestId === requestIdRef.current) setLoadingMore(false);
    }
  }, [filters, hasMore, loadingMore, nextCursor]);

  useEffect(() => {
    setItems([]);
    setNextCursor(null);
    setHasMore(false);
    setLoadingMore(false);
    setLoadMoreError(null);
  }, [filters]);

  return {
    ...asyncState,
    data: items,
    stale,
    syncedAt,
    loadMore,
    hasMore,
    loadingMore,
    loadMoreError,
  };
}
