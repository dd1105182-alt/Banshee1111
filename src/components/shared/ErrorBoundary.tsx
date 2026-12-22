import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { exportEmergencyBackup } from '../../services/storage.ts';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  exportMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      exportMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'Непредвиденная ошибка интерфейса.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep lightweight console diagnostics without touching user data
    console.error('ErrorBoundary caught error:', error, info.componentStack);
  }

  private handleExport = (): void => {
    const ok = exportEmergencyBackup();
    this.setState({
      exportMessage: ok
        ? 'Резервная копия сохранения выгружена в JSON.'
        : 'Выгружено текущее состояние по умолчанию (в localStorage не найдено записей).',
    });
  };

  private handleReload = (): void => {
    this.setState({ hasError: false, errorMessage: '', exportMessage: '' });
    window.location.reload();
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-canvas text-primary flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-2xl bg-surface border border-hairline p-6 space-y-5">
          <div className="space-y-1.5">
            <h1 className="font-display text-3xl font-semibold text-primary">
              Произошла ошибка экрана
            </h1>
            <p className="text-sm text-secondary leading-relaxed">
              Ваши кампании и настройки сохраняются локально в браузере. Сначала выгрузите резервную копию, затем перезагрузите экран.
            </p>
          </div>

          {this.state.errorMessage && (
            <pre className="p-3 rounded-lg bg-elevated border border-hairline text-xs font-mono-data text-secondary whitespace-pre-wrap break-words max-h-36 overflow-y-auto">
              {this.state.errorMessage}
            </pre>
          )}

          {this.state.exportMessage && (
            <p className="text-xs text-accent">{this.state.exportMessage}</p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={this.handleExport}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-hairline bg-elevated hover:bg-theme-hover text-primary transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Экспортировать сохранение
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-accent transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Перезагрузить экран
            </button>
          </div>
        </div>
      </div>
    );
  }
}
