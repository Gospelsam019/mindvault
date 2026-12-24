import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useCatalog } from './useCatalog';

const makeResource = (id: string) => ({
  id,
  name: `Resource ${id}`,
  description: `Description ${id}`,
  category: 'tools',
  price: 0,
  author: 'tester',
  createdAt: '2024-01-01T00:00:00.000Z',
});

const jsonResponse = (body: unknown) =>
  Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
  } as unknown as Response);

describe('useCatalog cursor pagination', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads multiple pages and appends deduplicated resources', async () => {
    fetchMock
      .mockImplementationOnce(() =>
        jsonResponse({
          items: [makeResource('1'), makeResource('2')],
          nextCursor: 'cursor-2',
        }),
      )
      .mockImplementationOnce(() =>
        jsonResponse({
          items: [makeResource('2'), makeResource('3')],
          nextCursor: null,
        }),
      );

    const { result } = renderHook(() => useCatalog());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.resources.map((r) => r.id)).toEqual(['1', '2']);
    expect(result.current.hasMore).toBe(true);

    await act(async () => {
      await result.current.loadMore();
    });

    expect(result.current.resources.map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(result.current.hasMore).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('cursor=cursor-2');
  });

  it('resets pagination to the first page when filters change', async () => {
    fetchMock
      .mockImplementationOnce(() =>
        jsonResponse({
          items: [makeResource('1'), makeResource('2')],
          nextCursor: 'cursor-2',
        }),
      )
      .mockImplementationOnce(() =>
        jsonResponse({
          items: [makeResource('3')],
          nextCursor: null,
        }),
      )
      .mockImplementationOnce(() =>
        jsonResponse({
          items: [makeResource('9')],
          nextCursor: null,
        }),
      );

    const { result } = renderHook(() => useCatalog());

    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.loadMore();
    });
    expect(result.current.resources.map((r) => r.id)).toEqual(['1', '2', '3']);

    await act(async () => {
      result.current.setSearch('wallet');
    });

    await waitFor(() =>
      expect(result.current.resources.map((r) => r.id)).toEqual(['9']),
    );
    expect(result.current.hasMore).toBe(false);
    expect(String(fetchMock.mock.calls[2][0])).toContain('search=wallet');
    expect(String(fetchMock.mock.calls[2][0])).not.toContain('cursor=');
  });
});
