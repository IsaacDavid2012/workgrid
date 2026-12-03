"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  BookOpen,
  CheckCheck,
  Download,
  ExternalLink,
  FileText,
  Plus,
  RefreshCw,
  Rss,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from "lucide-react";

interface FeedItem {
  id: string;
  folderId: string | null;
  title: string;
  feedUrl: string;
  unreadCount: number;
  lastError: string | null;
  active: boolean;
}

interface ArticleItem {
  id: string;
  feedId: string;
  feedTitle: string;
  url: string;
  title: string;
  author: string;
  summaryHtml: string;
  contentHtml: string;
  fullTextHtml: string | null;
  publishedAt: number;
  isRead: boolean;
  isStarred: boolean;
  savedNoteId: string | null;
}

export function RssWorkspace({ initialItemId }: { initialItemId?: string }) {
  const [feeds, setFeeds] = useState<FeedItem[]>([]);
  const [activeFilter, setActiveFilter] = useState<"unread" | "all" | "starred" | string>("unread");
  const [searchQuery, setSearchQuery] = useState("");
  const [articles, setArticles] = useState<ArticleItem[]>([]);
  const [selected, setSelected] = useState<ArticleItem | null>(null);
  const [feedUrlInput, setFeedUrlInput] = useState("");
  const [subscribing, setSubscribing] = useState(false);
  const [fetchingFull, setFetchingFull] = useState(false);
  const [readerTheme, setReaderTheme] = useState<"auto" | "sepia">("auto");
  const [fontSize, setFontSize] = useState<"sm" | "base" | "lg">("base");
  const [banner, setBanner] = useState<string | null>(null);
  const touchStartX = useRef<number>(0);

  const loadFeeds = useCallback(async () => {
    const res = await fetch("/api/v1/rss/feeds");
    if (res.ok) setFeeds((await res.json()).items || []);
  }, []);

  const loadArticles = useCallback(async () => {
    const params = new URLSearchParams({ limit: "50" });
    if (activeFilter === "unread") params.set("unread", "true");
    else if (activeFilter === "starred") params.set("starred", "true");
    else if (activeFilter !== "all") params.set("feedId", activeFilter);
    if (searchQuery.trim()) params.set("q", searchQuery.trim());

    const res = await fetch(`/api/v1/rss/items?${params.toString()}`);
    if (res.ok) {
      const list = ((await res.json()).items || []) as ArticleItem[];
      setArticles(list);
      if (initialItemId) {
        const hit = list.find((a) => a.id === initialItemId);
        if (hit) setSelected(hit);
      }
    }
  }, [activeFilter, searchQuery, initialItemId]);

  useEffect(() => {
    void loadFeeds();
  }, [loadFeeds]);

  useEffect(() => {
    void loadArticles();
  }, [loadArticles]);

  async function handleSubscribe(e: React.FormEvent) {
    e.preventDefault();
    if (!feedUrlInput.trim()) return;
    setSubscribing(true);
    setBanner(null);
    try {
      const res = await fetch("/api/v1/rss/feeds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: feedUrlInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner(data?.error?.message || "Failed to subscribe");
        return;
      }
      setFeedUrlInput("");
      setBanner(`Subscribed to "${data.feed.title}" (${data.addedItems} articles).`);
      await loadFeeds();
      await loadArticles();
    } finally {
      setSubscribing(false);
    }
  }

  async function selectArticle(item: ArticleItem) {
    setSelected(item);
    if (!item.isRead) {
      await fetch(`/api/v1/rss/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isRead: true }),
      });
      setArticles((prev) => prev.map((a) => (a.id === item.id ? { ...a, isRead: true } : a)));
      void loadFeeds();
    }
  }

  async function toggleStar(item: ArticleItem) {
    const next = !item.isStarred;
    await fetch(`/api/v1/rss/items/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isStarred: next }),
    });
    setArticles((prev) => prev.map((a) => (a.id === item.id ? { ...a, isStarred: next } : a)));
    if (selected?.id === item.id) setSelected({ ...selected, isStarred: next });
  }

  async function toggleRead(item: ArticleItem) {
    const next = !item.isRead;
    await fetch(`/api/v1/rss/items/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isRead: next }),
    });
    setArticles((prev) => prev.map((a) => (a.id === item.id ? { ...a, isRead: next } : a)));
    if (selected?.id === item.id) setSelected({ ...selected, isRead: next });
    void loadFeeds();
  }

  async function handleFetchFull() {
    if (!selected) return;
    setFetchingFull(true);
    try {
      const res = await fetch(`/api/v1/rss/items/${selected.id}/fetch-full`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setBanner(data?.error?.message || "Could not extract full article");
        return;
      }
      setSelected({ ...selected, fullTextHtml: data.fullTextHtml });
      setArticles((prev) =>
        prev.map((a) => (a.id === selected.id ? { ...a, fullTextHtml: data.fullTextHtml } : a)),
      );
    } finally {
      setFetchingFull(false);
    }
  }

  async function handleSaveToNote() {
    if (!selected) return;
    const res = await fetch(`/api/v1/rss/items/${selected.id}/save-to-note`, { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setSelected({ ...selected, savedNoteId: data.noteId });
      setBanner(`Saved "${data.title}" to Notes.`);
    }
  }

  async function handleMarkAllRead() {
    const body =
      activeFilter !== "unread" && activeFilter !== "all" && activeFilter !== "starred"
        ? { feedId: activeFilter }
        : {};
    await fetch("/api/v1/rss/items/mark-read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    await loadFeeds();
    await loadArticles();
  }

  async function handleOpmlImport(file: File | null) {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/v1/rss/opml/import", { method: "POST", body: fd });
    const data = await res.json();
    if (res.ok) {
      setBanner(`Imported ${data.imported} feeds from OPML (${data.totalInOpml} total).`);
      void loadFeeds();
    } else {
      setBanner(data?.error?.message || "OPML import failed");
    }
  }

  async function handleDeleteFeed(id: string) {
    await fetch(`/api/v1/rss/feeds?id=${id}`, { method: "DELETE" });
    if (activeFilter === id) setActiveFilter("unread");
    void loadFeeds();
    void loadArticles();
  }

  // Keyboard navigation: j/k next/prev, m toggle read, s star, v open original
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "j" && articles.length > 0) {
        const idx = articles.findIndex((a) => a.id === selected?.id);
        const next = articles[Math.min(articles.length - 1, idx + 1)];
        if (next) void selectArticle(next);
      } else if (e.key === "k" && articles.length > 0) {
        const idx = articles.findIndex((a) => a.id === selected?.id);
        const prev = articles[Math.max(0, idx - 1)];
        if (prev) void selectArticle(prev);
      } else if (e.key === "m" && selected) {
        void toggleRead(selected);
      } else if (e.key === "s" && selected) {
        void toggleStar(selected);
      } else if (e.key === "v" && selected?.url) {
        window.open(selected.url, "_blank", "noopener,noreferrer");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const readerBodyHtml = selected?.fullTextHtml || selected?.contentHtml || selected?.summaryHtml || "";

  return (
    <div className="flex h-[calc(100dvh-7.5rem)] flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:h-[calc(100dvh-6rem)] lg:flex-row">
      {/* Left Feeds Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[var(--border-subtle)] p-3 lg:flex">
        <form onSubmit={handleSubscribe} className="mb-3 flex gap-1.5">
          <input
            type="url"
            value={feedUrlInput}
            onChange={(e) => setFeedUrlInput(e.target.value)}
            required
            placeholder="Feed or website URL..."
            className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs"
          />
          <button
            type="submit"
            disabled={subscribing}
            title="Subscribe"
            className="rounded-lg bg-[var(--accent)] p-1.5 text-[var(--accent-fg)] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
          </button>
        </form>

        <nav className="space-y-0.5 text-xs">
          {(
            [
              { id: "unread", label: "Unread" },
              { id: "all", label: "All Articles" },
              { id: "starred", label: "Starred" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setActiveFilter(f.id)}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 font-medium ${
                activeFilter === f.id
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
              }`}
            >
              <span>{f.label}</span>
            </button>
          ))}
        </nav>

        <div className="mt-4 px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--fg-muted)]">
          Subscriptions ({feeds.length})
        </div>

        <div className="mt-1 flex-1 space-y-0.5 overflow-y-auto text-xs">
          {feeds.map((feed) => (
            <div
              key={feed.id}
              className={`group flex items-center justify-between rounded-lg px-2 py-1.5 ${
                activeFilter === feed.id
                  ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveFilter(feed.id)}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                <Rss className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{feed.title}</span>
              </button>
              <div className="flex items-center gap-1">
                {feed.unreadCount > 0 && (
                  <span className="rounded-full bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px]">
                    {feed.unreadCount}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void handleDeleteFeed(feed.id)}
                  className="hidden p-0.5 hover:text-[var(--danger)] group-hover:inline"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-2 flex gap-1.5 border-t border-[var(--border-subtle)] pt-2">
          <label className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1.5 text-[11px] hover:bg-[var(--bg-elevated)]">
            <Upload className="h-3 w-3" />
            OPML
            <input
              type="file"
              accept=".opml,.xml"
              className="sr-only"
              onChange={(e) => void handleOpmlImport(e.target.files?.[0] ?? null)}
            />
          </label>
          <a
            href="/api/v1/rss/opml/export"
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1.5 text-[11px] hover:bg-[var(--bg-elevated)]"
          >
            <Download className="h-3 w-3" />
            Export
          </a>
        </div>
      </aside>

      {/* Article List */}
      <section
        className={`flex flex-col border-r border-[var(--border-subtle)] lg:w-80 ${
          selected ? "hidden lg:flex" : "flex flex-1 lg:flex-none"
        }`}
      >
        <div className="flex items-center gap-1.5 border-b border-[var(--border-subtle)] p-2.5">
          <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search articles..."
              className="w-full bg-transparent text-xs focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => void handleMarkAllRead()}
            title="Mark all read"
            className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
          >
            <CheckCheck className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => void loadArticles()}
            title="Refresh"
            className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>

        {banner && (
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--accent)]">
            <span className="truncate">{banner}</span>
            <button type="button" onClick={() => setBanner(null)} className="ml-2 font-bold">
              ×
            </button>
          </div>
        )}

        <div className="flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto">
          {articles.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--fg-muted)]">
              No articles in this view. Paste any blog or RSS URL to subscribe!
            </div>
          ) : (
            articles.map((item) => (
              <div
                key={item.id}
                onClick={() => void selectArticle(item)}
                onTouchStart={(e) => {
                  touchStartX.current = e.touches[0]?.clientX ?? 0;
                }}
                onTouchEnd={(e) => {
                  const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
                  if (dx > 90) void toggleStar(item);
                  else if (dx < -90) void toggleRead(item);
                }}
                className={`cursor-pointer px-3.5 py-3 transition ${
                  selected?.id === item.id
                    ? "bg-[var(--accent-soft)]"
                    : "hover:bg-[var(--bg-elevated)]/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--fg-muted)]">
                  <span className="truncate">{item.feedTitle}</span>
                  <span>{new Date(item.publishedAt).toLocaleDateString()}</span>
                </div>
                <div className="mt-0.5 flex items-start justify-between gap-2">
                  <span className={`line-clamp-2 text-sm ${item.isRead ? "font-normal opacity-80" : "font-semibold"}`}>
                    {item.title}
                  </span>
                  {item.isStarred && <Star className="mt-0.5 h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Reader Pane */}
      <section
        className={`flex min-w-0 flex-1 flex-col ${selected ? "flex" : "hidden lg:flex"} ${
          readerTheme === "sepia" ? "bg-[#f4ecd8] text-[#3d3122]" : ""
        }`}
      >
        {!selected ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-sm text-[var(--fg-muted)]">
            <BookOpen className="mb-2 h-8 w-8 opacity-40" />
            Select an article to read
            <p className="mt-2 text-xs opacity-75">
              Shortcuts: <kbd>j</kbd>/<kbd>k</kbd> next/prev · <kbd>m</kbd> read · <kbd>s</kbd> star · <kbd>v</kbd> open
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-2">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="flex items-center gap-1 text-xs lg:hidden"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleFetchFull()}
                  disabled={fetchingFull}
                  className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs hover:bg-[var(--bg-elevated)]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {fetchingFull ? "Extracting..." : "Full Text"}
                </button>

                {selected.savedNoteId ? (
                  <Link
                    href={`/notes?id=${selected.savedNoteId}`}
                    className="flex items-center gap-1 rounded-lg bg-[var(--success-soft)] px-2.5 py-1 text-xs font-medium text-[var(--success)]"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    View in Notes
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleSaveToNote()}
                    className="flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-medium text-[var(--accent-fg)]"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Save to Notes
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void toggleStar(selected)}
                  className="rounded-lg p-1.5 hover:bg-[var(--bg-elevated)]"
                  title="Star (s)"
                >
                  <Star
                    className={`h-4 w-4 ${
                      selected.isStarred ? "fill-amber-400 text-amber-400" : "text-[var(--fg-muted)]"
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => setReaderTheme((t) => (t === "sepia" ? "auto" : "sepia"))}
                  className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px]"
                >
                  {readerTheme === "sepia" ? "Default" : "Sepia"}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setFontSize((s) => (s === "sm" ? "base" : s === "base" ? "lg" : "sm"))
                  }
                  className="rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px]"
                >
                  Aa
                </button>

                {selected.url && (
                  <a
                    href={selected.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open original (v)"
                    className="rounded-lg p-1.5 text-[var(--fg-muted)] hover:bg-[var(--bg-elevated)]"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>
            </div>

            <article className="mx-auto w-full max-w-2xl flex-1 overflow-y-auto px-6 py-6">
              <div className="text-xs opacity-70">
                {selected.feedTitle}
                {selected.author ? ` · ${selected.author}` : ""} ·{" "}
                {new Date(selected.publishedAt).toLocaleString()}
              </div>
              <h1 className="mt-2 text-2xl font-bold tracking-tight">{selected.title}</h1>
              <div
                className={`mt-6 space-y-4 leading-relaxed ${
                  fontSize === "lg" ? "text-lg" : fontSize === "sm" ? "text-sm" : "text-base"
                }`}
                dangerouslySetInnerHTML={{ __html: readerBodyHtml }}
              />
            </article>
          </>
        )}
      </section>
    </div>
  );
}
