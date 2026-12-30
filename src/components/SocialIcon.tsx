import React from 'react';
import { BRAND_ASSETS, toBrowserMediaProxyUrl } from '../constants/proTalkStorage';

interface SocialIconProps {
  platform: string;
  className?: string;
  size?: number;
}

export default function SocialIcon({ platform, className = '', size = 16 }: SocialIconProps) {
  const normPlatform = platform.toLowerCase();

  // Unified elegant, monochromatic social icon colors (slate-600 or custom)
  const defaultColors = 'text-slate-600 shrink-0 fill-current';

  switch (normPlatform) {
    case 'telegram':
    case 'tg':
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M11.944 0A12 12 0 0 0 .12 11.856a12 12 0 0 0 11.56 12.13 12 12 0 0 0 12.2-11.56A12 12 0 0 0 12 0l-.056.002zM18.12 7.828c-.144.809-1.298 5.758-1.884 8.913-.243 1.32-.734 1.763-1.2 1.808-1.011.088-1.78-.675-2.756-1.316-1.531-1.001-2.396-1.625-3.882-2.603-1.716-1.133-.604-1.758.375-2.774.256-.263 4.706-4.321 4.793-4.693.011-.044.022-.164-.044-.223-.067-.058-.163-.038-.234-.022-.102.022-1.737 1.102-4.904 3.245-.464.318-.884.476-1.261.464-.413-.013-1.211-.238-1.803-.431-.726-.237-1.3-.362-1.248-.767.027-.21.318-.427.873-.647 3.42-1.488 5.698-2.469 6.836-2.943 3.245-1.353 3.924-1.588 4.364-1.595.097 0 .314.024.453.136.117.094.149.227.159.324.013.097.022.282-.013.437z" />
        </svg>
      );
    case 'vk':
      return (
        <img 
          src={toBrowserMediaProxyUrl(BRAND_ASSETS.vkLogo)} 
          alt="VK" 
          referrerPolicy="no-referrer"
          width={size} 
          height={size} 
          className={`object-contain inline-block shrink-0 ${className}`}
          style={{ width: size, height: size }}
        />
      );
    case 'ok':
      return (
        <img 
          src={toBrowserMediaProxyUrl(BRAND_ASSETS.okLogo)} 
          alt="Одноклассники" 
          referrerPolicy="no-referrer"
          width={size} 
          height={size} 
          className={`object-contain inline-block shrink-0 ${className}`}
          style={{ width: size, height: size }}
        />
      );
    case 'instagram':
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.051.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z" />
        </svg>
      );
    case 'x':
    case 'twitter':
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      );
    case 'facebook':
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
        </svg>
      );
    case 'dzen':
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M12 0L14.733 9.267L24 12L14.733 14.733L12 24L9.267 14.733L0 12L9.267 9.267L12 0Z" />
        </svg>
      );
    case 'telegraph':
      return (
        <svg
          viewBox="0 0 24 24"
          width={size}
          height={size}
          className={`${defaultColors} ${className}`}
        >
          <path d="M4 4h16v3.5h-6.2V20h-3.6V7.5H4V4z" />
        </svg>
      );
    case 'livejournal':
      return (
        <svg
          viewBox="0 0 24 24"
          width={size}
          height={size}
          className={`${defaultColors} ${className}`}
        >
          <path d="M3 3l5.5 2.2 9.8 9.8-3.3 3.3-9.8-9.8L3 3zm13.4 13.4l2.1-2.1L21 17l-4 4-0.6-4.6z" />
        </svg>
      );
    case 'bastyon':
      return (
        <svg
          viewBox="0 0 24 24"
          width={size}
          height={size}
          className={`${defaultColors} ${className}`}
        >
          <path d="M12 2L4 6.5v11L12 22l8-4.5v-11L12 2zm0 2.3l5.6 3.1-5.6 3.1-5.6-3.1L12 4.3zm-6 4.8l5 2.8v6.2l-5-2.8V9.1zm7 9v-6.2l5-2.8v6.2l-5 2.8z" />
        </svg>
      );
    case 'boosty':
      return (
        <svg
          viewBox="0 0 24 24"
          width={size}
          height={size}
          className={`${defaultColors} ${className}`}
        >
          <path d="M13.6 2L6.8 14.3h4.1l-1.5 7.7 7.8-12.5h-4.3L13.6 2z" />
        </svg>
      );
    case 'tenchat':
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 14h-2v-5H7V9h8v2h-2v5z" />
        </svg>
      );
    case 'setka':
      return (
        <img 
          src={toBrowserMediaProxyUrl(BRAND_ASSETS.setkaLogo)} 
          alt="Сетка" 
          referrerPolicy="no-referrer"
          width={size} 
          height={size} 
          className={`object-contain inline-block shrink-0 ${className}`}
          style={{ width: size, height: size }}
        />
      );
    case 'tiktok':
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.02 1.62 4.17 1.23 1.33 2.95 2.06 4.78 2.15v3.91c-1.63-.04-3.23-.59-4.54-1.58-.1-.08-.2-.16-.3-.24v6.1C18 19.43 14.18 23 9.49 23 4.85 23 1 19.16 1 14.5c0-4.63 3.77-8.4 8.4-8.4.38 0 .76.03 1.13.08V10.1c-.37-.08-.75-.11-1.13-.11-2.48 0-4.5 2.02-4.5 4.5s2.02 4.5 4.5 4.5c2.3 0 4.19-1.74 4.47-3.99.02-.13.03-.27.03-.4V.02z" />
        </svg>
      );
    case 'pinterest':
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M12 0C5.373 0 0 5.373 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.405.042-3.441.218-.937 1.407-5.965 1.407-5.965s-.359-.719-.359-1.782c0-1.668.967-2.914 2.171-2.914 1.023 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.993-.283 1.194.599 2.169 1.775 2.169 2.13 0 3.769-2.246 3.769-5.489 0-2.871-2.063-4.878-5.01-4.878-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738a.3.3 0 0 1 .069.288c-.098.407-.315 1.286-.358 1.458-.057.233-.189.282-.435.168-1.625-.755-2.639-3.13-2.639-5.035 0-4.099 2.981-7.863 8.588-7.863 4.509 0 8.014 3.213 8.014 7.509 0 4.479-2.824 8.083-6.742 8.083-1.317 0-2.556-.684-2.98-1.492 0 0-.651 2.478-.81 3.085-.292 1.119-1.082 2.522-1.612 3.385C10.29 23.903 11.134 24 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0z" />
        </svg>
      );
    case 'linkedin':
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M22.23 0H1.77C.8 0 0 .77 0 1.72v20.56C0 23.23.8 24 1.77 24h20.46c.98 0 1.77-.77 1.77-1.72V1.72C24 .77 23.2 0 22.23 0zM7.12 20.45H3.56V9h3.56v11.45zM5.34 7.43c-1.14 0-2.06-.92-2.06-2.06 0-1.14.92-2.06 2.06-2.06 1.14 0 2.06.92 2.06 2.06 0 1.14-.92 2.06-2.06 2.06zm15.11 13.02h-3.56v-5.6c0-1.34-.03-3.05-1.86-3.05-1.86 0-2.14 1.45-2.14 2.95v5.7H9.33V9h3.42v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.45v6.29z" />
        </svg>
      );
    case 'discord':
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 .074.074 0 0 0-.085-.03c-.225-.395-.466-.885-.683-1.25a.074.074 0 0 0-.079-.037 19.736 19.736 0 0 0-4.885 1.515.069.069 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.873-.894.077.077 0 0 1-.008-.128c.126-.093.252-.19.372-.287a.075.075 0 0 1 .077-.011c3.92 1.793 8.18 1.793 12.061 0a.073.073 0 0 1 .078.009c.12.099.246.195.373.289a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.075.075 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03a.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.1825 0-2.1569-1.085-2.1569-2.42s.9556-2.416 2.157-2.416c1.21 0 2.176 1.096 2.157 2.416 0 1.335-.956 2.42-2.157 2.42zm7.975 0c-1.183 0-2.157-1.085-2.157-2.42s.956-2.416 2.157-2.416c1.21 0 2.176 1.096 2.157 2.416 0 1.335-.946 2.42-2.157 2.42z" />
        </svg>
      );
    case 'max':
      return (
        <img 
          src={toBrowserMediaProxyUrl(BRAND_ASSETS.maxLogo)} 
          alt="Max" 
          referrerPolicy="no-referrer"
          width={size} 
          height={size} 
          className={`object-contain inline-block shrink-0 ${className}`}
          style={{ width: size, height: size }}
        />
      );
    default:
      return (
        <svg 
          viewBox="0 0 24 24" 
          width={size} 
          height={size} 
          className={`${defaultColors} ${className}`}
        >
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
        </svg>
      );
  }
}
