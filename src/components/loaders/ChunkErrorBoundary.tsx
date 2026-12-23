import React from 'react';
import { RefreshCw } from 'lucide-react';
import { isDynamicImportError, triggerChunkReloadOnce } from '../../utils/loading/lazyWithRetry';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  isChunkError: boolean;
}

export class ChunkErrorBoundary extends React.Component<Props, State> {
  declare props: Readonly<Props>;
  state: State;

  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, isChunkError: false };
  }

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      isChunkError: isDynamicImportError(error)
    };
  }

  componentDidCatch(error: unknown): void {
    if (isDynamicImportError(error)) {
      triggerChunkReloadOnce();
    }
  }

  private handleReload = (): void => {
    try {
      window.sessionStorage.removeItem('iismm_chunk_reload_at');
    } catch {}
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen w-full flex items-center justify-center p-4 bg-[linear-gradient(135deg,rgba(224,242,254,0.85),rgba(252,231,243,0.85),rgba(255,237,213,0.85),rgba(252,231,243,0.85),rgba(224,242,254,0.85))]">
        <div className="w-full max-w-md rounded-2xl p-[1.5px] bg-[linear-gradient(135deg,#38bdf8,#f472b6,#fb923c,#f472b6,#38bdf8)] shadow-lg">
          <div className="rounded-2xl p-6 text-center bg-[linear-gradient(135deg,rgba(224,242,254,0.72),rgba(252,231,243,0.72),rgba(255,237,213,0.72),rgba(252,231,243,0.72),rgba(224,242,254,0.72))] backdrop-blur-md">
            <h2 className="text-lg font-semibold mb-2 bg-[linear-gradient(135deg,#0284c7,#db2777,#ea580c,#db2777,#0284c7)] bg-clip-text text-transparent">
              {this.state.isChunkError ? 'Приложение обновилось' : 'Не удалось загрузить экран'}
            </h2>
            <p className="text-[15px] text-slate-800 leading-relaxed mb-5 break-words">
              {this.state.isChunkError
                ? 'Загружается свежая версия модулей после обновления сервера. Нажмите кнопку ниже, если страница не обновилась сама.'
                : 'Произошла временная ошибка при открытии раздела. Попробуйте обновить страницу.'}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-5 py-2.5 rounded-xl text-[15px] font-medium text-white bg-[linear-gradient(135deg,#38bdf8,#f472b6,#fb923c,#f472b6,#38bdf8)] shadow-md hover:opacity-95 transition-opacity cursor-pointer"
            >
              <RefreshCw className="w-4 h-4 shrink-0" />
              <span>Обновить страницу</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
