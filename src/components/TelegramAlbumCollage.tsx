import React, { useState, useEffect, useMemo } from 'react';
import { Layers, Play, X, ChevronLeft, ChevronRight, Maximize2, Video as VideoIcon, Image as ImageIcon } from 'lucide-react';

export interface TelegramAlbumCollageProps {
  urls: string[];
  className?: string;
  onItemClick?: (index: number, url: string) => void;
}

interface MediaDimension {
  width: number;
  height: number;
  ratio: number; // width / height
  isVideo: boolean;
}

import { isVideoMediaUrl } from '../utils/urlUtils';
import { markProTalkMediaUrlFailed, toBrowserMediaProxyUrl } from '../constants/proTalkStorage';

export function isVideoUrl(url: string): boolean {
  if (!url) return false;
  return isVideoMediaUrl(url) || url.split('?')[0].toLowerCase().endsWith('.ogg');
}

export const TelegramAlbumCollage: React.FC<TelegramAlbumCollageProps> = ({
  urls,
  className = '',
  onItemClick
}) => {
  // Filter out empty URLs
  const validUrls = useMemo(() => {
    return urls.filter(u => u && typeof u === 'string' && u.trim().length > 0).slice(0, 10);
  }, [urls]);

  const [dimensions, setDimensions] = useState<{ [url: string]: MediaDimension }>({});
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  // Measure dimensions of images and videos
  useEffect(() => {
    validUrls.forEach((url) => {
      if (dimensions[url]) return;

      const isVid = isVideoUrl(url);
      const proxiedUrl = toBrowserMediaProxyUrl(url);
      if (!proxiedUrl) {
        setDimensions(prev => ({
          ...prev,
          [url]: isVid
            ? { width: 16, height: 9, ratio: 16 / 9, isVideo: true }
            : { width: 1, height: 1, ratio: 1, isVideo: false }
        }));
        return;
      }
      if (isVid) {
        // Video metadata probe
        const video = document.createElement('video');
        video.src = proxiedUrl;
        video.onloadedmetadata = () => {
          const w = video.videoWidth || 16;
          const h = video.videoHeight || 9;
          setDimensions(prev => ({
            ...prev,
            [url]: { width: w, height: h, ratio: w / h, isVideo: true }
          }));
        };
        video.onerror = () => {
          markProTalkMediaUrlFailed(url);
          setDimensions(prev => ({
            ...prev,
            [url]: { width: 16, height: 9, ratio: 16 / 9, isVideo: true }
          }));
        };
      } else {
        // Image probe
        const img = new Image();
        img.src = proxiedUrl;
        img.onload = () => {
          const w = img.naturalWidth || 1;
          const h = img.naturalHeight || 1;
          setDimensions(prev => ({
            ...prev,
            [url]: { width: w, height: h, ratio: w / h, isVideo: false }
          }));
        };
        img.onerror = () => {
          markProTalkMediaUrlFailed(url);
          setDimensions(prev => ({
            ...prev,
            [url]: { width: 1, height: 1, ratio: 1, isVideo: false }
          }));
        };
      }
    });
  }, [validUrls]);

  const count = validUrls.length;

  if (count === 0) {
    return (
      <div className={`w-full py-8 px-4 rounded-xl border border-dashed border-pink-300 bg-gradient-to-r from-sky-50 via-pink-50 via-orange-50 to-sky-50 flex flex-col items-center justify-center space-y-2 text-center text-slate-600 ${className}`}>
        <div className="w-10 h-10 rounded-xl bg-white/80 border border-pink-200 flex items-center justify-center text-pink-600 shadow-xs">
          <Layers size={20} />
        </div>
        <div className="text-sm font-bold text-slate-800">Альбом не содержит файлов</div>
        <div className="text-xs text-slate-500 max-w-xs">
          Загрузите от 1 до 10 фото или видео в блоке вложений
        </div>
      </div>
    );
  }

  const handleMediaClick = (idx: number, url: string) => {
    if (onItemClick) {
      onItemClick(idx, url);
    } else {
      setLightboxIndex(idx);
    }
  };

  // Render individual media tile preserving natural aspect ratio (no cropping)
  const renderTile = (url: string, index: number, extraClasses = '', maxHeightClass = 'max-h-[420px]') => {
    const isVid = isVideoUrl(url) || dimensions[url]?.isVideo;

    return (
      <div
        key={`${url}-${index}`}
        onClick={() => handleMediaClick(index, url)}
        className={`relative overflow-hidden group cursor-pointer rounded-lg border border-pink-200/80 bg-gradient-to-br from-sky-50/75 via-pink-50/75 to-orange-50/75 flex items-center justify-center transition-all min-w-0 ${extraClasses}`}
      >
        {isVid ? (
          <div className="w-full relative flex items-center justify-center">
            <video
              src={toBrowserMediaProxyUrl(url)}
              playsInline
              muted
              preload="metadata"
              className={`w-auto h-auto max-w-full ${maxHeightClass} object-contain mx-auto block`}
            />
            {/* Video overlay badge */}
            <div className="absolute inset-0 bg-white/10 group-hover:bg-white/20 transition-colors flex items-center justify-center pointer-events-none">
              <div className="w-10 h-10 rounded-full bg-white/90 text-pink-600 flex items-center justify-center shadow-lg transform group-hover:scale-110 transition-transform">
                <Play size={18} className="fill-pink-600 ml-0.5" />
              </div>
            </div>
            <div className="absolute top-2 left-2 bg-gradient-to-r from-sky-500/90 via-pink-500/90 to-orange-500/90 text-white text-[14px] font-bold px-2 py-0.5 rounded-lg flex items-center space-x-1 shadow-sm">
              <VideoIcon size={14} />
              <span>Видео</span>
            </div>
          </div>
        ) : (
          <div className="w-full relative flex items-center justify-center">
            <img
              src={toBrowserMediaProxyUrl(url)}
              alt={`album-item-${index + 1}`}
              onError={() => markProTalkMediaUrlFailed(url)}
              className={`w-auto h-auto max-w-full ${maxHeightClass} object-contain mx-auto block transition-transform duration-300 group-hover:scale-[1.01]`}
              loading="lazy"
            />
          </div>
        )}

        {/* Zoom icon on hover */}
        <div className="absolute bottom-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity bg-gradient-to-r from-sky-500/90 via-pink-500/90 to-orange-500/90 text-white p-1.5 rounded-lg shadow-sm pointer-events-none">
          <Maximize2 size={14} />
        </div>
      </div>
    );
  };

  // Generate aspect-ratio-preserving album grid depending on item count and orientation
  const renderCollageLayout = () => {
    if (count === 1) {
      return (
        <div className="w-full overflow-hidden rounded-xl border border-pink-200 shadow-2xs">
          {renderTile(validUrls[0], 0, 'w-full', 'max-h-[80vh]')}
        </div>
      );
    }

    if (count === 2) {
      const dim0 = dimensions[validUrls[0]];
      const dim1 = dimensions[validUrls[1]];
      const bothHorizontal = Boolean(dim0 && dim1 && dim0.ratio > 1.35 && dim1.ratio > 1.35);

      return (
        <div
          className={`w-full grid gap-1.5 items-start rounded-xl border border-pink-200/80 p-1.5 bg-white/55 shadow-2xs ${
            bothHorizontal ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
          }`}
        >
          {renderTile(validUrls[0], 0, 'w-full', 'max-h-[60vh]')}
          {renderTile(validUrls[1], 1, 'w-full', 'max-h-[60vh]')}
        </div>
      );
    }

    if (count === 3) {
      const dim0 = dimensions[validUrls[0]];
      const isFirstWide = Boolean(dim0 && dim0.ratio > 1.25);

      if (isFirstWide) {
        return (
          <div className="w-full space-y-1.5 rounded-xl border border-pink-200/80 p-1.5 bg-white/55 shadow-2xs">
            {renderTile(validUrls[0], 0, 'w-full', 'max-h-[60vh]')}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 items-start">
              {renderTile(validUrls[1], 1, 'w-full', 'max-h-[55vh]')}
              {renderTile(validUrls[2], 2, 'w-full', 'max-h-[55vh]')}
            </div>
          </div>
        );
      }

      return (
        <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-1.5 items-start rounded-xl border border-pink-200/80 p-1.5 bg-white/55 shadow-2xs">
          {validUrls.map((url, i) => renderTile(url, i, 'w-full', 'max-h-[55vh]'))}
        </div>
      );
    }

    if (count === 4) {
      const dim0 = dimensions[validUrls[0]];
      const isFirstWide = Boolean(dim0 && dim0.ratio > 1.35);

      if (isFirstWide) {
        return (
          <div className="w-full space-y-1.5 rounded-xl border border-pink-200/80 p-1.5 bg-white/55 shadow-2xs">
            {renderTile(validUrls[0], 0, 'w-full', 'max-h-[60vh]')}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 items-start">
              {renderTile(validUrls[1], 1, 'w-full', 'max-h-[48vh]')}
              {renderTile(validUrls[2], 2, 'w-full', 'max-h-[48vh]')}
              {renderTile(validUrls[3], 3, 'w-full', 'max-h-[48vh]')}
            </div>
          </div>
        );
      }

      return (
        <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-1.5 items-start rounded-xl border border-pink-200/80 p-1.5 bg-white/55 shadow-2xs">
          {validUrls.map((url, i) => renderTile(url, i, 'w-full', 'max-h-[52vh]'))}
        </div>
      );
    }

    return (
      <div className="w-full grid grid-cols-2 sm:grid-cols-3 gap-1.5 items-start rounded-xl border border-pink-200/80 p-1.5 bg-white/55 shadow-2xs">
        {validUrls.map((url, i) => renderTile(url, i, 'w-full', 'max-h-[46vh]'))}
      </div>
    );
  };

  return (
    <div className={`space-y-1.5 ${className}`}>
      {/* Telegram-style album header badge */}
      <div className="flex items-center justify-between flex-wrap gap-1.5 text-[14px] text-slate-700 font-semibold px-0.5">
        <div className="flex items-center space-x-1.5 text-pink-700 font-bold">
          <Layers size={15} className="text-pink-600 shrink-0" />
          <span>Альбом Telegram ({count} из 10)</span>
        </div>
        <span className="text-[14px] text-slate-600">
          Клик для просмотра
        </span>
      </div>

      {/* Collage container */}
      {renderCollageLayout()}

      {/* Lightbox Modal */}
      {lightboxIndex !== null && validUrls[lightboxIndex] && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative max-w-4xl w-full max-h-[90vh] flex flex-col items-center justify-center"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header controls */}
            <div className="w-full flex items-center justify-between text-white pb-3">
              <div className="flex items-center space-x-2 text-sm font-bold">
                {isVideoUrl(validUrls[lightboxIndex]) ? <VideoIcon size={16} /> : <ImageIcon size={16} />}
                <span>Файл {lightboxIndex + 1} из {count}</span>
              </div>
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                className="p-2 text-white/80 hover:text-white bg-white/10 hover:bg-white/20 rounded-xl transition-all cursor-pointer"
                title="Закрыть"
              >
                <X size={20} />
              </button>
            </div>

            {/* Main media display */}
            <div className="w-full max-h-[75vh] flex items-center justify-center rounded-2xl overflow-hidden bg-black/50 border border-white/20 shadow-2xl">
              {isVideoUrl(validUrls[lightboxIndex]) ? (
                <video
                  src={toBrowserMediaProxyUrl(validUrls[lightboxIndex])}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-[75vh] max-w-full rounded-xl"
                />
              ) : (
                <img
                  src={toBrowserMediaProxyUrl(validUrls[lightboxIndex])}
                  alt={`preview-${lightboxIndex}`}
                  className="max-h-[75vh] max-w-full object-contain rounded-xl"
                />
              )}
            </div>

            {/* Prev / Next controls */}
            {count > 1 && (
              <div className="flex items-center justify-center space-x-4 pt-4">
                <button
                  type="button"
                  onClick={() => setLightboxIndex((lightboxIndex - 1 + count) % count)}
                  className="p-2.5 bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 text-white rounded-xl hover:opacity-90 transition-all cursor-pointer shadow-lg flex items-center space-x-1"
                >
                  <ChevronLeft size={18} />
                  <span className="text-xs font-bold">Назад</span>
                </button>

                <div className="flex space-x-1.5">
                  {validUrls.map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setLightboxIndex(i)}
                      className={`h-2 rounded-full transition-all cursor-pointer ${
                        i === lightboxIndex ? 'w-6 bg-pink-500' : 'w-2 bg-white/40 hover:bg-white/70'
                      }`}
                    />
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setLightboxIndex((lightboxIndex + 1) % count)}
                  className="p-2.5 bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 text-white rounded-xl hover:opacity-90 transition-all cursor-pointer shadow-lg flex items-center space-x-1"
                >
                  <span className="text-xs font-bold">Вперед</span>
                  <ChevronRight size={18} />
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
