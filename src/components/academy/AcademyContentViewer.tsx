import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  BookOpen,
  Search,
  ChevronDown,
  ChevronRight,
  Loader2,
  FileText
} from 'lucide-react';
import {
  MarkdownRenderer,
  ZoomableMarkdownImage,
  ImageLightboxModal,
  LightboxImageItem
} from '../MarkdownRenderer';
import {
  ACADEMY_SECTIONS,
  ACADEMY_BLOCK_GRADIENT,
  ACADEMY_VIBRANT_GRADIENT,
  ACADEMY_TEXT_GRADIENT,
  AcademyArticleItem,
  AcademySectionInfo,
  fetchAcademyCatalog,
  fetchAcademyArticlesChunk
} from './academyConstants';

export interface AcademyContentViewerProps {
  initialSectionSlug?: string;
  initialArticleId?: string;
  compactMode?: boolean;
  onSectionChange?: (sectionSlug: string) => void;
  onNavigate?: (path: string) => void;
}

const SEARCH_BATCH_SIZE = 4;

export const AcademyContentViewer: React.FC<AcademyContentViewerProps> = ({
  initialSectionSlug,
  initialArticleId,
  compactMode = false,
  onSectionChange,
  onNavigate
}) => {
  const [sections, setSections] = useState<AcademySectionInfo[]>(ACADEMY_SECTIONS);
  const [catalogArticles, setCatalogArticles] = useState<AcademyArticleItem[]>([]);
  const [fullArticlesById, setFullArticlesById] = useState<Record<string, AcademyArticleItem>>({});
  const [catalogLoading, setCatalogLoading] = useState<boolean>(true);
  const [articleLoading, setArticleLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedSectionSlug, setSelectedSectionSlug] = useState<string>(
    initialSectionSlug && ACADEMY_SECTIONS.some(s => s.slug === initialSectionSlug)
      ? initialSectionSlug
      : ACADEMY_SECTIONS[0].slug
  );
  const [selectedArticleId, setSelectedArticleId] = useState<string>(initialArticleId || '');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [searchResults, setSearchResults] = useState<AcademyArticleItem[]>([]);
  const [searchHasMore, setSearchHasMore] = useState<boolean>(false);
  const [searchLoading, setSearchLoading] = useState<boolean>(false);
  const [mobileSectionDropdownOpen, setMobileSectionDropdownOpen] = useState<boolean>(false);
  const [lightboxImage, setLightboxImage] = useState<LightboxImageItem | null>(null);
  const searchSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialSectionSlug && ACADEMY_SECTIONS.some(s => s.slug === initialSectionSlug)) {
      setSelectedSectionSlug(initialSectionSlug);
    }
  }, [initialSectionSlug]);

  useEffect(() => {
    if (initialArticleId) {
      setSelectedArticleId(initialArticleId);
    }
  }, [initialArticleId]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Stage 1: Load lightweight catalog + only the first needed article in parallel
  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    setArticleLoading(true);
    setError(null);

    const firstArticlePromise = initialArticleId
      ? fetchAcademyArticlesChunk({ articleId: initialArticleId })
      : fetchAcademyArticlesChunk({ sectionSlug: selectedSectionSlug, limit: 1, offset: 0 });

    firstArticlePromise
      .then(chunk => {
        if (!active) return;
        const first = chunk.articles[0];
        if (first) {
          setFullArticlesById(prev => ({ ...prev, [first.id]: first }));
          setSelectedArticleId(prev => prev || first.id);
        }
      })
      .catch(err => {
        if (!active) return;
        setError(err.message || 'Не удалось загрузить статью Академии');
      })
      .finally(() => {
        if (active) setArticleLoading(false);
      });

    fetchAcademyCatalog()
      .then(data => {
        if (!active) return;
        setSections(data.sections);
        setCatalogArticles(data.articles);
      })
      .catch(err => {
        if (!active) return;
        setError(prev => prev || err.message || 'Не удалось загрузить разделы Академии');
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Stage 2: Chunked search results from server when searching
  useEffect(() => {
    if (!debouncedSearch) {
      setSearchResults([]);
      setSearchHasMore(false);
      return;
    }
    let active = true;
    setSearchLoading(true);
    fetchAcademyArticlesChunk({ search: debouncedSearch, limit: SEARCH_BATCH_SIZE, offset: 0 })
      .then(chunk => {
        if (!active) return;
        setSearchResults(chunk.articles);
        setSearchHasMore(chunk.hasMore);
        if (chunk.articles.length > 0) {
          setFullArticlesById(prev => {
            const next = { ...prev };
            for (const a of chunk.articles) next[a.id] = a;
            return next;
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSearchLoading(false);
      });
    return () => {
      active = false;
    };
  }, [debouncedSearch]);

  const loadMoreSearchResults = () => {
    if (searchLoading || !searchHasMore || !debouncedSearch) return;
    setSearchLoading(true);
    fetchAcademyArticlesChunk({
      search: debouncedSearch,
      limit: SEARCH_BATCH_SIZE,
      offset: searchResults.length
    })
      .then(chunk => {
        setSearchResults(prev => {
          const seen = new Set(prev.map(p => p.id));
          return [...prev, ...chunk.articles.filter(a => !seen.has(a.id))];
        });
        setSearchHasMore(chunk.hasMore);
        if (chunk.articles.length > 0) {
          setFullArticlesById(prev => {
            const next = { ...prev };
            for (const a of chunk.articles) next[a.id] = a;
            return next;
          });
        }
      })
      .catch(() => {})
      .finally(() => setSearchLoading(false));
  };

  useEffect(() => {
    if (!debouncedSearch || !searchHasMore || !searchSentinelRef.current) return;
    const obs = new IntersectionObserver(
      entries => {
        if (entries[0]?.isIntersecting) {
          loadMoreSearchResults();
        }
      },
      { rootMargin: '160px' }
    );
    obs.observe(searchSentinelRef.current);
    return () => obs.disconnect();
  }, [debouncedSearch, searchHasMore, searchResults.length, searchLoading]);

  const activeSection = useMemo(
    () => sections.find(s => s.slug === selectedSectionSlug) || sections[0],
    [sections, selectedSectionSlug]
  );

  const sectionArticles = useMemo(() => {
    if (debouncedSearch) {
      return searchResults;
    }
    const fromCatalog = catalogArticles.filter(a => a.sectionSlug === selectedSectionSlug);
    if (fromCatalog.length > 0) return fromCatalog;
    return (Object.values(fullArticlesById) as AcademyArticleItem[]).filter(a => a.sectionSlug === selectedSectionSlug);
  }, [catalogArticles, fullArticlesById, selectedSectionSlug, debouncedSearch, searchResults]);

  useEffect(() => {
    if (sectionArticles.length === 0) {
      return;
    }
    if (!selectedArticleId || !sectionArticles.some(a => a.id === selectedArticleId)) {
      setSelectedArticleId(sectionArticles[0].id);
    }
  }, [sectionArticles, selectedArticleId]);

  const activeMeta = useMemo(
    () => sectionArticles.find(a => a.id === selectedArticleId) || sectionArticles[0] || null,
    [sectionArticles, selectedArticleId]
  );

  const activeArticle = useMemo(() => {
    if (!activeMeta) {
      return selectedArticleId ? fullArticlesById[selectedArticleId] || null : null;
    }
    return fullArticlesById[activeMeta.id] || (activeMeta.content ? activeMeta : null);
  }, [activeMeta, fullArticlesById, selectedArticleId]);

  // Stage 3: On-demand fetch whenever user opens an article whose full content is not cached yet
  useEffect(() => {
    const targetId = activeMeta?.id || selectedArticleId;
    if (!targetId || fullArticlesById[targetId]?.content) return;

    let active = true;
    setArticleLoading(true);
    fetchAcademyArticlesChunk({ articleId: targetId })
      .then(chunk => {
        if (!active) return;
        const loaded = chunk.articles[0];
        if (loaded) {
          setFullArticlesById(prev => ({ ...prev, [loaded.id]: loaded }));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setArticleLoading(false);
      });

    return () => {
      active = false;
    };
  }, [activeMeta?.id, selectedArticleId]);

  const handleSelectSection = (slug: string) => {
    setSelectedSectionSlug(slug);
    setSearchQuery('');
    setDebouncedSearch('');
    setMobileSectionDropdownOpen(false);
    const firstInCatalog = catalogArticles.find(a => a.sectionSlug === slug);
    if (firstInCatalog) {
      setSelectedArticleId(firstInCatalog.id);
    } else {
      setSelectedArticleId('');
    }
    onSectionChange?.(slug);
  };

  const countForSection = (slug: string) => {
    const count = catalogArticles.filter(a => a.sectionSlug === slug).length;
    return count > 0 ? count : null;
  };

  return (
    <div className="w-full min-w-0 space-y-4 text-left text-[14px]">
      {error && (
        <div className={`p-[1.5px] rounded-3xl ${ACADEMY_VIBRANT_GRADIENT}`}>
          <div className={`rounded-[22.5px] p-4 text-center ${ACADEMY_BLOCK_GRADIENT}`}>
            <p className="text-[14px] font-bold text-rose-700">{error}</p>
          </div>
        </div>
      )}

      {/* Search bar + Mobile Section Dropdown Selector (zero horizontal scroll) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        <div className="lg:hidden w-full min-w-0 relative">
          <button
            type="button"
            onClick={() => setMobileSectionDropdownOpen(prev => !prev)}
            className={`w-full px-4 py-3 rounded-2xl text-white font-bold text-[14px] shadow-sm flex items-center justify-between gap-2 cursor-pointer transition-all ${ACADEMY_VIBRANT_GRADIENT}`}
          >
            <span className="truncate text-left">
              Раздел: {activeSection?.title || 'Выберите раздел'}
            </span>
            <ChevronDown
              className={`w-5 h-5 shrink-0 transition-transform ${
                mobileSectionDropdownOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {mobileSectionDropdownOpen && (
            <div className={`mt-2 p-[1.5px] rounded-2xl shadow-lg ${ACADEMY_VIBRANT_GRADIENT}`}>
              <div className={`rounded-[14.5px] p-2 space-y-1.5 ${ACADEMY_BLOCK_GRADIENT}`}>
                {sections.map((sec, idx) => {
                  const count = countForSection(sec.slug);
                  const isCurrent = sec.slug === selectedSectionSlug && !debouncedSearch;
                  return (
                    <button
                      key={sec.slug}
                      type="button"
                      onClick={() => handleSelectSection(sec.slug)}
                      className={`w-full px-3.5 py-2.5 rounded-xl text-[14px] font-bold text-left flex items-center justify-between gap-2 cursor-pointer transition-all ${
                        isCurrent
                          ? `${ACADEMY_VIBRANT_GRADIENT} text-white shadow-xs`
                          : 'text-slate-800 hover:bg-pink-100/60'
                      }`}
                    >
                      <span className="min-w-0 break-words">
                        {idx + 1}. {sec.title}
                      </span>
                      {count !== null && (
                        <span
                          className={`text-[14px] shrink-0 font-semibold ${
                            isCurrent ? 'text-white' : 'text-slate-600'
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-12 w-full min-w-0">
          <div className={`p-[1.5px] rounded-2xl ${ACADEMY_VIBRANT_GRADIENT}`}>
            <div className={`rounded-[14.5px] px-3.5 py-2 flex items-center gap-2.5 ${ACADEMY_BLOCK_GRADIENT}`}>
              <Search className="w-4 h-4 text-pink-600 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Поиск по разделам и статьям Академии..."
                className="w-full min-w-0 bg-transparent text-[14px] font-medium text-slate-900 placeholder:text-slate-600 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setDebouncedSearch('');
                  }}
                  className={`px-3 py-1 rounded-xl text-white text-[14px] font-bold cursor-pointer shrink-0 ${ACADEMY_VIBRANT_GRADIENT}`}
                >
                  Сбросить
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Layout: Desktop Left Sections Column + Right Articles & Rich Reader */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="hidden lg:block lg:col-span-4 xl:col-span-3 min-w-0">
          <div className={`p-[1.5px] rounded-3xl ${ACADEMY_VIBRANT_GRADIENT}`}>
            <div className={`rounded-[22.5px] p-3.5 space-y-2 ${ACADEMY_BLOCK_GRADIENT}`}>
              <div className="px-2 py-1">
                <h3 className={`text-[16px] font-extrabold ${ACADEMY_TEXT_GRADIENT}`}>
                  Разделы обучения
                </h3>
              </div>

              <div className="space-y-1.5">
                {sections.map((sec, idx) => {
                  const count = countForSection(sec.slug);
                  const isSelected = sec.slug === selectedSectionSlug && !debouncedSearch;
                  return (
                    <button
                      key={sec.slug}
                      type="button"
                      onClick={() => handleSelectSection(sec.slug)}
                      className={`w-full px-3.5 py-3 rounded-2xl text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? `${ACADEMY_VIBRANT_GRADIENT} text-white shadow-sm`
                          : 'text-slate-800 hover:bg-pink-100/60 border border-pink-300/60'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[14px] font-bold leading-snug break-words">
                          {idx + 1}. {sec.title}
                        </div>
                      </div>
                      {count !== null && (
                        <span
                          className={`text-[14px] font-bold shrink-0 ${
                            isSelected ? 'text-white' : 'text-pink-700'
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 xl:col-span-9 min-w-0 space-y-4">
          {!debouncedSearch && activeSection && !compactMode && (
            <div className={`p-[1.5px] rounded-3xl ${ACADEMY_VIBRANT_GRADIENT}`}>
              <div className={`rounded-[22.5px] p-4 sm:p-5 space-y-1.5 ${ACADEMY_BLOCK_GRADIENT}`}>
                <h2 className={`text-[18px] sm:text-[20px] font-extrabold break-words ${ACADEMY_TEXT_GRADIENT}`}>
                  {activeSection.title}
                </h2>
                <p className="text-[14px] text-slate-800 font-medium leading-relaxed break-words">
                  {activeSection.description}
                </p>
              </div>
            </div>
          )}

          {sectionArticles.length > 1 && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {sectionArticles.map(art => {
                  const isActive = (activeArticle?.id || activeMeta?.id) === art.id;
                  return (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => setSelectedArticleId(art.id)}
                      className={`w-full min-w-0 p-[1.5px] rounded-2xl text-left transition-all cursor-pointer ${ACADEMY_VIBRANT_GRADIENT}`}
                    >
                      <div
                        className={`h-full rounded-[14.5px] p-3.5 flex items-start justify-between gap-2 transition-all ${
                          isActive
                            ? `${ACADEMY_VIBRANT_GRADIENT} text-white`
                            : `${ACADEMY_BLOCK_GRADIENT} text-slate-900`
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            <FileText
                              className={`w-4 h-4 shrink-0 ${
                                isActive ? 'text-white' : 'text-pink-600'
                              }`}
                            />
                            <span className="text-[14px] font-bold leading-snug break-words">
                              {art.title}
                            </span>
                          </div>
                          {art.summary && (
                            <p
                              className={`text-[14px] leading-snug line-clamp-2 break-words ${
                                isActive ? 'text-white/95' : 'text-slate-700'
                              }`}
                            >
                              {art.summary}
                            </p>
                          )}
                        </div>
                        <ChevronRight
                          className={`w-4 h-4 shrink-0 mt-1 ${
                            isActive ? 'text-white' : 'text-pink-600'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              {debouncedSearch && searchHasMore && (
                <div ref={searchSentinelRef} className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={loadMoreSearchResults}
                    disabled={searchLoading}
                    className={`px-4 py-2 rounded-2xl text-white font-bold text-[14px] shadow-xs cursor-pointer inline-flex items-center gap-2 disabled:opacity-60 ${ACADEMY_VIBRANT_GRADIENT}`}
                  >
                    {searchLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{searchLoading ? 'Загружаем ещё...' : 'Показать еще результаты'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {activeArticle ? (
            <div className={`p-[1.5px] rounded-3xl shadow-sm ${ACADEMY_VIBRANT_GRADIENT}`}>
              <article className={`rounded-[22.5px] p-4 sm:p-6 space-y-4 min-w-0 overflow-hidden ${ACADEMY_BLOCK_GRADIENT}`}>
                <div className="border-b border-pink-300/70 pb-3 space-y-1.5">
                  <div className="text-[14px] font-semibold text-pink-700 break-words">
                    {activeArticle.sectionTitle}
                  </div>
                  <h3 className={`text-[18px] sm:text-[22px] font-extrabold leading-snug break-words ${ACADEMY_TEXT_GRADIENT}`}>
                    {activeArticle.title}
                  </h3>
                  {activeArticle.summary && (
                    <p className="text-[14px] text-slate-800 font-medium leading-relaxed break-words">
                      {activeArticle.summary}
                    </p>
                  )}
                </div>

                {activeArticle.attachmentUrl && (
                  <ZoomableMarkdownImage
                    url={activeArticle.attachmentUrl}
                    alt={activeArticle.title}
                    isCompact={compactMode}
                    onImageClick={(url, alt) => setLightboxImage({ url, alt })}
                  />
                )}

                <div
                  className="text-[15px] text-slate-900 leading-relaxed min-w-0 break-words"
                  onClick={e => {
                    const anchor = (e.target as HTMLElement)?.closest('a');
                    const href = anchor?.getAttribute('href');
                    if (href && href.startsWith('/') && onNavigate) {
                      e.preventDefault();
                      onNavigate(href);
                    }
                  }}
                >
                  <MarkdownRenderer
                    content={activeArticle.content}
                    format={activeArticle.formatMode || 'rich'}
                    attachmentUrls={activeArticle.attachmentUrls}
                    inlineButtons={activeArticle.inlineButtons as any}
                    onImageClick={(url, alt) => setLightboxImage({ url, alt })}
                  />
                </div>
              </article>
            </div>
          ) : articleLoading || catalogLoading || searchLoading ? (
            <div className={`p-[1.5px] rounded-3xl ${ACADEMY_VIBRANT_GRADIENT}`}>
              <div className={`rounded-[22.5px] p-8 flex flex-col items-center justify-center gap-3 ${ACADEMY_BLOCK_GRADIENT}`}>
                <Loader2 className="w-7 h-7 text-pink-600 animate-spin" />
                <p className="text-[15px] font-semibold text-slate-800">
                  {activeMeta?.title ? `Загружаем статью «${activeMeta.title}»...` : 'Загружаем статью Академии...'}
                </p>
              </div>
            </div>
          ) : (
            <div className={`p-[1.5px] rounded-3xl ${ACADEMY_VIBRANT_GRADIENT}`}>
              <div className={`rounded-[22.5px] p-8 text-center space-y-2 ${ACADEMY_BLOCK_GRADIENT}`}>
                <BookOpen className="w-8 h-8 text-pink-600 mx-auto" />
                <p className="text-[15px] font-bold text-slate-900">
                  В этом разделе пока нет опубликованных статей
                </p>
                <p className="text-[14px] text-slate-700">
                  Попробуйте выбрать другой раздел обучения или изменить поисковый запрос.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      <ImageLightboxModal
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
      />
    </div>
  );
};
