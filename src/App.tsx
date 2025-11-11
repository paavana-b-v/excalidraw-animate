import { useState, useEffect } from 'react';
import AnimateApp from './AnimateApp';
import ExcalidrawApp from './ExcalidrawApp';

import type { AppState, BinaryFiles } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';

const STORAGE_KEY = 'excalidraw-app';

const loadFromStorage = ():
  | { elements: ExcalidrawElement[]; appState: AppState; files: BinaryFiles }
  | undefined => {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '');
    data.appState.collaborators = new Map();
    data.scrollToContent = true;
    return data;
  } catch {
    return undefined;
  }
};

const saveToStorage = (data: {
  elements: readonly ExcalidrawElement[];
  appState: AppState;
  files: BinaryFiles;
}) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
};

type ViewMode = 'animate' | 'excalidraw';
type Theme = 'light' | 'dark';

const App = () => {
  // default to edit/excalidraw so Shift+E is available there
  const [mode, setMode] = useState<ViewMode>('excalidraw');
  const [theme, setTheme] = useState<Theme>(
    () => (localStorage.getItem('theme') as Theme | null) ?? 'light',
  );

  useEffect(() => {
    document.documentElement.classList.remove('light', 'dark');
    document.documentElement.classList.add(theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  // Keyboard shortcuts:
  // - Shift+E: go to animate (only when in edit/excalidraw mode)
  // - Escape: go to edit (only when in animate mode)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;

      // don't trigger while typing in inputs/textareas or contenteditable
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable)
      ) {
        return;
      }

      // When in edit (excalidraw) mode: Shift+E -> go to animate
      if (mode === 'excalidraw' && e.key.toLowerCase() === 'e' && e.shiftKey) {
        setMode('animate');
        e.preventDefault();
        return;
      }

      // When in animate mode: Escape -> go to edit (excalidraw)
      if (mode === 'animate' && e.key === 'Escape') {
        setMode('excalidraw');
        e.preventDefault();
        return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode]);

  const toggleMode = () => {
    setMode((prev) => (prev === 'animate' ? 'excalidraw' : 'animate'));
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  return (
    <div>
      <div
        style={{
          position: 'absolute',
          zIndex: 10,
          top: 0,
          left: 0,
          display: 'flex',
          gap: 5,
        }}
      >
        <button
          className="app-button app-button-compact"
          onClick={toggleMode}
          title={
            mode === 'animate' ? 'Switch to edit mode' : 'Switch to animate mode'
          }
        >
          {mode === 'animate' ? 'Edit' : 'Animate'}
        </button>

        {/* Contextual shortcut buttons:
            - When in edit/excalidraw mode show a button to jump to Animate (Shift+E)
            - When in animate mode show a button to jump to Edit (Esc)
        */}
        {mode === 'excalidraw' ? (
          <button
            className="app-button app-button-compact"
            onClick={() => setMode('animate')}
            title="Go to animate (Shift+E)"
            aria-label="Go to animate (Shift+E)"
          >
            Shift+E
          </button>
        ) : (
          <button
            className="app-button app-button-compact"
            onClick={() => setMode('excalidraw')}
            title="Exit to edit (Esc)"
            aria-label="Exit to edit (Esc)"
          >
            Esc
          </button>
        )}

        <button
          className="app-button app-button-compact"
          onClick={toggleTheme}
          title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
        >
          {theme === 'light' ? '🌙' : '☀️'}
        </button>
      </div>

      {mode === 'animate' ? (
        <AnimateApp initialData={loadFromStorage()} theme={theme} />
      ) : (
        <ExcalidrawApp
          initialData={loadFromStorage()}
          onChangeData={(data) => saveToStorage(data)}
          theme={theme}
        />
      )}
    </div>
  );
};

export default App;

