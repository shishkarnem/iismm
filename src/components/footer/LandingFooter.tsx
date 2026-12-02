import React from 'react';
import ShinyLogo from '../ShinyLogo';
import { EcosystemProductsBar } from './EcosystemProductsBar';

interface LandingFooterProps {
  appVersion: string;
  onNavigate: (path: string) => void;
}

export const LandingFooter: React.FC<LandingFooterProps> = ({ appVersion, onNavigate }) => {
  return (
    <footer className="mt-auto py-8 sm:py-10 bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 backdrop-blur-xl text-slate-800 border-t border-pink-300/80 px-[5%] rounded-t-2xl sm:rounded-t-3xl w-full min-w-0">
      <div className="w-full space-y-5 text-[14px] font-semibold min-w-0">
        {/* Блок 1: Широкий блок Продукты экосистемы на всю доступную ширину с отступами 5% по краям */}
        <EcosystemProductsBar />

        {/* Блок 2: Объединённый единый блок — название, версия, документы, реквизиты и ссылки поддержки */}
        <div className="w-full min-w-0 p-[1.5px] rounded-2xl shadow-2xs bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400">
          <div className="w-full min-w-0 rounded-[14.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-4 sm:p-6 space-y-5">
            <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-5 min-w-0">
              {/* Название, логотип, версия и описание */}
              <div className="flex flex-col gap-2 min-w-0 xl:max-w-sm">
                <div className="flex items-center gap-3">
                  <ShinyLogo height={34} />
                </div>
                <p className="text-slate-800 font-semibold text-[14px] leading-snug break-words">
                  &copy; 2026 ИИSMM {appVersion}. Все права защищены.
                </p>
                <span className="font-mono text-[14px] text-slate-700 break-words">
                  Платформа SMM-автопостинга
                </span>
              </div>

              {/* Юридические реквизиты компании */}
              <div className="text-left text-[14px] text-slate-800 space-y-1.5 min-w-0 flex-1">
                <div className="font-bold text-slate-900 text-[15px] break-words">
                  ООО «РентРоп» (ОСН, НДС 5% на подписки)
                </div>
                <div className="break-words">
                  <span className="text-slate-700">Юридический адрес:</span> г. Москва, пер. Духовской, д. 17, стр. 15, помещ. 11Н/2
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1">
                  <span>
                    <span className="text-slate-700">ОГРН:</span> 1217700234157
                  </span>
                  <span>
                    <span className="text-slate-700">ИНН:</span> 7726477438
                  </span>
                  <span>
                    <span className="text-slate-700">E-mail:</span>{' '}
                    <a href="mailto:info@arenda-ropa.com" className="text-sky-700 hover:underline font-bold break-all">
                      info@arenda-ropa.com
                    </a>
                  </span>
                </div>
              </div>
            </div>

            {/* Ссылки на правовые документы в светлых градиентах в едином объединённом блоке */}
            <div className="pt-4 border-t border-pink-300/75 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 min-w-0">
              {[
                { href: '/oferta', label: 'Публичная оферта' },
                { href: '/privacy', label: 'Политика конфиденциальности' },
                { href: '/agreement', label: 'Пользовательское соглашение' },
                { href: '/consent', label: 'Согласие на обработку данных' }
              ].map((doc) => (
                <a
                  key={doc.href}
                  href={doc.href}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(doc.href);
                  }}
                  className="p-[1.5px] rounded-xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-2xs hover:brightness-98 active:scale-98 transition-all cursor-pointer min-w-0 flex"
                >
                  <span className="w-full px-3.5 py-2.5 min-h-[44px] rounded-[10.5px] bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 text-slate-900 font-bold text-[14px] text-center flex items-center justify-center break-words leading-snug">
                    {doc.label}
                  </span>
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default LandingFooter;
