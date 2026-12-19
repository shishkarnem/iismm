import React, { useState, useEffect, useMemo } from 'react';
import { ImageIcon } from 'lucide-react';
import { getCachedMediaUrl, isMediaUrlKnownFailed } from '../utils/mediaCache';
import { markProTalkMediaUrlFailed, normalizeProTalkMediaUrl } from '../constants/proTalkStorage';

interface CachedMediaImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  fallbackIcon?: React.ReactNode;
}

export const CachedMediaImage: React.FC<CachedMediaImageProps> = ({
  src,
  alt = '',
  className = '',
  fallbackIcon,
  ...props
}) => {
  const normalizedSrc = useMemo(() => normalizeProTalkMediaUrl(src || '') || (src || ''), [src]);

  const isDirectLoadable = useMemo(() => {
    if (!normalizedSrc) return false;
    return (
      normalizedSrc.startsWith('data:') ||
      normalizedSrc.startsWith('blob:') ||
      normalizedSrc.startsWith('/') ||
      /^https?:\/\/file\.pro-talk\.ru\/tgf\//i.test(normalizedSrc)
    );
  }, [normalizedSrc]);

  const [cachedSrc, setCachedSrc] = useState<string>(() => {
    if (!normalizedSrc || isMediaUrlKnownFailed(normalizedSrc)) return '';
    return isDirectLoadable ? normalizedSrc : '';
  });
  const [hasError, setHasError] = useState<boolean>(() => !normalizedSrc || isMediaUrlKnownFailed(normalizedSrc));
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [triedProxyFallback, setTriedProxyFallback] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    setTriedProxyFallback(false);

    if (!normalizedSrc || isMediaUrlKnownFailed(normalizedSrc)) {
      setCachedSrc('');
      setHasError(true);
      setIsLoaded(false);
      return;
    }

    if (isDirectLoadable) {
      setHasError(false);
      setCachedSrc(normalizedSrc);
      setIsLoaded(false);
      return;
    }

    setHasError(false);
    setIsLoaded(false);
    setCachedSrc('');

    getCachedMediaUrl(normalizedSrc)
      .then((resolvedUrl) => {
        if (!isMounted) return;
        if (!resolvedUrl) {
          setCachedSrc('');
          setHasError(true);
          return;
        }
        setCachedSrc(resolvedUrl);
      })
      .catch(() => {
        if (isMounted) {
          setCachedSrc('');
          setHasError(true);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [normalizedSrc, isDirectLoadable]);

  if (hasError || !normalizedSrc) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-sky-100/70 via-pink-100/70 to-orange-100/70 text-pink-600 border border-pink-200/80 ${className}`}
      >
        {fallbackIcon || <ImageIcon size={20} />}
      </div>
    );
  }

  if (!cachedSrc) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-sky-100/60 via-pink-100/60 to-orange-100/60 text-pink-500/70 border border-pink-200/60 animate-pulse ${className}`}
      >
        {fallbackIcon || <ImageIcon size={20} />}
      </div>
    );
  }

  return (
    <img
      src={cachedSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={`${className} ${!isLoaded ? 'opacity-90' : 'opacity-100'} transition-opacity duration-200`}
      onLoad={() => setIsLoaded(true)}
      onError={() => {
        if (isDirectLoadable && !triedProxyFallback && normalizedSrc.startsWith('http')) {
          setTriedProxyFallback(true);
          getCachedMediaUrl(normalizedSrc)
            .then((resolvedUrl) => {
              if (resolvedUrl) {
                setCachedSrc(resolvedUrl);
              } else {
                markProTalkMediaUrlFailed(normalizedSrc);
                setHasError(true);
              }
            })
            .catch(() => {
              markProTalkMediaUrlFailed(normalizedSrc);
              setHasError(true);
            });
          return;
        }
        if (normalizedSrc) {
          markProTalkMediaUrlFailed(normalizedSrc);
        }
        setHasError(true);
      }}
      referrerPolicy="no-referrer"
      {...props}
    />
  );
};
