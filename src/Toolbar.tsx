import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { fileOpen, fileSave } from 'browser-fs-access';

import {
  exportToSvg,
  restoreElements,
  loadFromBlob,
  loadLibraryFromBlob,
  getNonDeletedElements,
} from '@excalidraw/excalidraw';
import type { BinaryFiles } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';

import GitHubCorner from './GitHubCorner';
import { getBeginTimeList } from './animate';
import { exportToSvgFile, exportToWebmFile, prepareWebmData } from './export';
import { applyThemeToSvg } from './useLoadSvg';

const loadFromJSON = async () => {
  const blob = await fileOpen({
    description: 'Excalidraw files',
  });
  return loadFromBlob(blob, null, null);
};

const linkRegex =
  /#json=([a-zA-Z0-9_-]+),?([a-zA-Z0-9_-]*)|^http.*\.excalidrawlib$/;

const getCombinedBeginTimeList = (svgList: Props['svgList']) => {
  const beginTimeList = ([] as number[]).concat(
    ...svgList.map(({ svg }) =>
      getBeginTimeList(svg).map((n) => Math.floor(n / 100) * 100),
    ),
  );
  return [...new Set(beginTimeList)].sort((a, b) => a - b);
};

const removeBackgroundRect = (svg: SVGSVGElement): SVGSVGElement => {
  const cloned = svg.cloneNode(true) as SVGSVGElement;
  const firstRect = cloned.querySelector('rect');
  if (firstRect) {
    firstRect.remove();
  }
  return cloned;
};

type Props = {
  svgList: {
    svg: SVGSVGElement;
    finishedMs: number;
  }[];
  loadDataList: (
    data: {
      elements: readonly ExcalidrawElement[];
      appState: Parameters<typeof exportToSvg>[0]['appState'];
      files: BinaryFiles;
    }[],
  ) => void;
  theme: 'light' | 'dark';
};

const Toolbar = ({ svgList, loadDataList, theme }: Props) => {
  const [showToolbar, setShowToolbar] = useState<boolean | 'never'>(false);
  const [paused, setPaused] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [webmData, setWebmData] = useState<Blob>();
  const [showExport, setShowExport] = useState(false);
  const [exportTheme, setExportTheme] = useState<'light' | 'dark'>(theme);
  const [exportBackground, setExportBackground] = useState(false);
  const [animationSpeed, setAnimationSpeed] = useState(1);
  const [loopAnimation, setLoopAnimation] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipOpen, setPipOpen] = useState(false);
  const pipRef = useRef<HTMLDivElement | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportLogs, setExportLogs] = useState<string[]>([]);

  // refs for abort/cancel handling and workers/recorders
  const recorderRef = useRef<MediaRecorder | null>(null);
  const progressAbortRef = useRef(false);
  const currentProcessRef = useRef<string | null>(null);
  const progressIntervalRef = useRef<any | null>(null);

  // helper to add log entry
  const addLog = (msg: string) => {
    setExportLogs((prev) => [...prev, `[${new Date().toLocaleTimeString()}] ${msg}`]);
  };

  useEffect(() => {
    setWebmData(undefined);
  }, [svgList]);

  // Calculate total duration from SVG list
  useEffect(() => {
    if (svgList.length > 0) {
      const maxDuration = Math.max(...svgList.map(({ finishedMs }) => finishedMs));
      setTotalDuration(maxDuration);
    }
  }, [svgList]);

  // Apply animation speed to all SVGs
  useEffect(() => {
    svgList.forEach(({ svg }) => {
      svg.style.animationPlayState = paused ? 'paused' : 'running';
      // Set playback rate for SVG animations
      const animations = svg.getAnimations ? svg.getAnimations() : [];
      animations.forEach((anim: any) => {
        anim.playbackRate = animationSpeed;
      });
    });
  }, [svgList, animationSpeed, paused]);

  // Update time display periodically
  const timeUpdateInterval = useRef<NodeJS.Timeout>();
  useEffect(() => {
    timeUpdateInterval.current = setInterval(() => {
      if (svgList.length > 0 && !paused) {
        const time = svgList[0].svg.getCurrentTime() * 1000;
        setCurrentTime(time);
        
        // Handle loop
        if (time >= totalDuration && loopAnimation && totalDuration > 0) {
          svgList.forEach(({ svg }) => {
            svg.setCurrentTime(0);
          });
          setCurrentTime(0);
        }
      }
    }, 100);
    
    return () => {
      if (timeUpdateInterval.current) {
        clearInterval(timeUpdateInterval.current);
      }
    };
  }, [svgList, paused, loopAnimation, totalDuration]);

  // handle grid overlay and zoom when toggles change
  useEffect(() => {
    if (!svgList.length) return;
    const container = svgList[0].svg.parentElement as HTMLElement | null;
    if (!container) return;

    // grid overlay
    let gridEl = container.querySelector('.__grid_overlay') as HTMLDivElement | null;
    if (showGrid) {
      if (!gridEl) {
        gridEl = document.createElement('div');
        gridEl.className = '__grid_overlay';
        Object.assign(gridEl.style, {
          position: 'absolute',
          inset: '0',
          pointerEvents: 'none',
          backgroundImage:
            'linear-gradient(rgba(0,0,0,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(0,0,0,0.06) 1px, transparent 1px)',
          backgroundSize: '20px 20px, 20px 20px',
          borderRadius: '0',
          zIndex: '1',
        });
        // ensure container positioned
        container.style.position = container.style.position || 'relative';
        container.appendChild(gridEl);
      }
    } else {
      if (gridEl) gridEl.remove();
    }

    // zoom
    container.style.transform = `scale(${zoomLevel})`;
    container.style.transformOrigin = 'center top';
  }, [showGrid, zoomLevel, svgList]);

  useEffect(() => {
    svgList.forEach(({ svg }) => {
      if (paused) {
        svg.pauseAnimations();
      } else {
        svg.unpauseAnimations();
      }
    });
  }, [svgList, paused]);

  useEffect(() => {
    const hash = window.location.hash.slice(1);
    const searchParams = new URLSearchParams(hash);
    if (searchParams.get('toolbar') !== 'no') {
      setShowToolbar(true);
    } else {
      setShowToolbar('never');
    }
  }, []);

  const loadFile = async () => {
    const data = await loadFromJSON();
    loadDataList([data]);
  };

  useEffect(() => {
    if (!showExport) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowExport(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showExport]);

  const loadLibrary = async () => {
    const blob = await fileOpen({
      description: 'Excalidraw library files',
      extensions: ['.json', '.excalidrawlib'],
      mimeTypes: ['application/json'],
    });
    const libraryItems = await loadLibraryFromBlob(blob);
    const dataList = libraryItems.map((libraryItem) =>
      getNonDeletedElements(restoreElements(libraryItem.elements, null)),
    );
    loadDataList(
      dataList.map((elements) => ({ elements, appState: {}, files: {} })),
    );
  };

  const loadLink = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const match = linkRegex.exec(link);
    if (!match) {
      window.alert('Invalid link');
      return;
    }
    if (match[1]) {
      window.location.hash = match[0];
    } else {
      window.location.hash = `library=${match[0]}`;
    }
    window.location.reload();
  };

  const togglePausedAnimations = useCallback(() => {
    if (!svgList.length) {
      return;
    }
    setPaused((p) => !p);
  }, [svgList]);

  const timer = useRef<NodeJS.Timeout>(undefined);
  const stepForwardAnimations = useCallback(() => {
    if (!svgList.length) {
      return;
    }
    const beginTimeList = getCombinedBeginTimeList(svgList);
    const currentTime = svgList[0].svg.getCurrentTime() * 1000;
    let nextTime = beginTimeList.find((t) => t > currentTime + 50);
    if (nextTime) {
      nextTime -= 1;
    } else {
      nextTime = currentTime + 500;
    }
    clearTimeout(timer.current as NodeJS.Timeout);
    svgList.forEach(({ svg }) => {
      svg.unpauseAnimations();
    });
    timer.current = setTimeout(() => {
      svgList.forEach(({ svg }) => {
        svg.pauseAnimations();
        svg.setCurrentTime((nextTime as number) / 1000);
      });
      setPaused(true);
    }, nextTime - currentTime);
  }, [svgList]);

  const resetAnimations = useCallback(() => {
    svgList.forEach(({ svg }) => {
      svg.setCurrentTime(0);
    });
  }, [svgList]);

  useEffect(() => {
    const onKeydown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      
      // Don't trigger shortcuts while typing in inputs
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.isContentEditable)
      ) {
        return;
      }

      if (e.key.toLowerCase() === 'p') {
        togglePausedAnimations();
      } else if (e.key.toLowerCase() === 's') {
        stepForwardAnimations();
      } else if (e.key.toLowerCase() === 'r') {
        resetAnimations();
      } else if (e.key === ' ') {
        // Space bar: play/pause
        e.preventDefault();
        togglePausedAnimations();
      } else if (e.key === 'ArrowUp') {
        // Arrow up: increase speed
        e.preventDefault();
        setAnimationSpeed((prev) => Math.min(prev + 0.25, 3));
      } else if (e.key === 'ArrowDown') {
        // Arrow down: decrease speed
        e.preventDefault();
        setAnimationSpeed((prev) => Math.max(prev - 0.25, 0.25));
      } else if (e.key.toLowerCase() === 'f') {
        // fullscreen toggle
        e.preventDefault();
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
        } else {
          document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
        }
      } else if (e.key.toLowerCase() === 'q') {
        // toggle toolbar
        setShowToolbar((s) => (typeof s === 'boolean' ? !s : s));
      } else {
        // show toolbar otherwise
        setShowToolbar((s) => (typeof s === 'boolean' ? true : s));
      }
    };
    document.addEventListener('keydown', onKeydown);
    return () => {
      document.removeEventListener('keydown', onKeydown);
    };
  }, [togglePausedAnimations, stepForwardAnimations, resetAnimations]);

  // cleanup pip if necessary when unmount
  useEffect(() => {
    return () => {
      if (pipRef.current) {
        pipRef.current.remove();
        pipRef.current = null;
      }
    };
  }, []);

  const hideToolbar = () => {
    setShowToolbar((s) => (typeof s === 'boolean' ? false : s));
  };

  const exportToSvg = () => {
    if (!svgList.length) {
      return;
    }
    svgList.forEach(({ svg }) => {
      if (exportTheme === 'light' && exportBackground) {
        exportToSvgFile(svg);
      } else if (exportTheme === 'light' && !exportBackground) {
        exportToSvgFile(removeBackgroundRect(svg));
      } else if (exportTheme === 'dark' && exportBackground) {
        exportToSvgFile(applyThemeToSvg(svg, 'dark'));
      } else if (exportTheme === 'dark' && !exportBackground) {
        exportToSvgFile(applyThemeToSvg(removeBackgroundRect(svg), 'dark'));
      }
    });
  };

  const exportToWebm = async () => {
    if (!svgList.length) {
      return;
    }
    if (webmData) {
      await exportToWebmFile(webmData);
      return;
    }
    setProcessing(true);
    setShowToolbar(false);
    try {
      const data = await prepareWebmData(svgList);
      setWebmData(data);
    } catch (e) {
      console.log(e);
    }
    setShowToolbar(true);
    setProcessing(false);
  };

  // Export individual frames as PNG files packaged into a ZIP (single download)
  const exportFrames = async () => {
    if (!svgList.length) return;
    setShowExportModal(true);
    setExportLogs([]);
    addLog('Starting frame export...');
    setProcessing(true);
    setProgress(0);
    setProgressLabel('Preparing frames');
    progressAbortRef.current = false;
    currentProcessRef.current = 'frames';
    try {
      // Collect a list of times to sample using begin time lists
      const times = getCombinedBeginTimeList(svgList);
      if (!times.length) {
        // fallback: just sample start and end
        times.push(0);
      }

      // Use JSZip to collect frames and generate a ZIP
      const JSZipMod = (await import('jszip')) as any;
      const JSZip = JSZipMod.default ?? JSZipMod;
      const zip = new JSZip();

      for (let i = 0; i < times.length; i++) {
        if (progressAbortRef.current) break;
        const t = times[i];
        svgList.forEach(({ svg }) => {
          svg.pauseAnimations();
          svg.setCurrentTime(t / 1000);
        });

        // Render first svg to PNG
        const svg = svgList[0].svg;
        const svgStr = new XMLSerializer().serializeToString(svg);
        const img = new Image();
        const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(svgBlob);
        // draw image on canvas
        // each frame added to zip
        // update progress to reflect frame collection (we'll reserve 0-80% for this)
        // and use ZIP generation progress for the remaining 20%
        // draw and add to zip
        await new Promise<void>((resolve) => {
          img.onload = async () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.width || svg.viewBox.baseVal.width || 800;
            canvas.height = img.height || svg.viewBox.baseVal.height || 600;
            const ctx = canvas.getContext('2d');
            if (ctx) ctx.drawImage(img, 0, 0);
            canvas.toBlob(async (blob) => {
              if (blob) {
                zip.file(`frame-${String(i).padStart(3, '0')}.png`, blob, { binary: true });
              }
              URL.revokeObjectURL(url);
              setProgress(Math.round(((i + 1) / times.length) * 80));
              resolve();
            });
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve();
          };
          img.src = url;
        });
      }

      if (progressAbortRef.current) {
        addLog('Frame export cancelled by user');
        window.alert('Frame export cancelled');
      } else {
        // generate zip (use JSZip's progress callback)
        setProgressLabel('Creating ZIP');
        addLog('Packaging frames into ZIP...');
        const zipBlob = await zip.generateAsync({ type: 'blob' }, (meta: any) => {
          // meta.percent is 0-100
          setProgress(Math.round(80 + (meta.percent || 0) * 0.2));
        });
        await fileSave(zipBlob, { fileName: 'excalidraw-frames.zip', extensions: ['.zip'] });
        addLog('Frame export completed successfully');
      }
    } catch (e) {
      console.error(e);
      addLog(`Frame export failed: ${(e as Error).message}`);
      window.alert('Failed to export frames');
    }
    setProcessing(false);
    setProgress(null);
    setProgressLabel(null);
    currentProcessRef.current = null;
  };

  // Export as WebM (most reliable video format)
  // Export as animated GIF using canvas frames

  // Generate shareable link by encoding data into hash
  const generateShareableLink = () => {
    try {
      const stored = localStorage.getItem('excalidraw-app') || '{}';
      const b64 = btoa(unescape(encodeURIComponent(stored)));
      const url = `${window.location.origin}${window.location.pathname}#data=${b64}`;
      void navigator.clipboard?.writeText(url);
      window.alert('Shareable link copied to clipboard');
      return url;
    } catch (e) {
      console.error(e);
      window.alert('Failed to generate shareable link');
    }
  };

  const generateEmbedCode = () => {
    const url = generateShareableLink();
    if (!url) return;
    const code = `<iframe src="${url}" width="800" height="600" frameborder="0" allow="autoplay; fullscreen"></iframe>`;
    void navigator.clipboard?.writeText(code);
    window.alert('Embed code copied to clipboard');
    return code;
  };

  // Cancel / abort handler
  const cancelProcessing = () => {
    progressAbortRef.current = true;
    const cur = currentProcessRef.current;
    if (cur === 'mp4') {
      try {
        if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
      } catch {}
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }
    }
    // frames: we check flag and skip zip generation
    setProcessing(false);
    setProgress(null);
    setProgressLabel(null);
    currentProcessRef.current = null;
  };

  // listen for the dispatched cancel event (used by the Cancel button)
  useEffect(() => {
    const handler = () => cancelProcessing();
    window.addEventListener('excalidraw-animate-cancel', handler as EventListener);
    return () => window.removeEventListener('excalidraw-animate-cancel', handler as EventListener);
  }, []);

  if (showToolbar !== true) {
    return null;
  }

  const Toggle = ({
    checked,
    onChange,
    ariaLabel,
    title,
  }: {
    checked: boolean;
    onChange: () => void;
    ariaLabel: string;
    title: string;
  }) => (
    <button
      type="button"
      onClick={onChange}
      aria-label={ariaLabel}
      title={title}
      style={{
        position: 'relative',
        width: 52,
        height: 28,
        borderRadius: 999,
        background: checked
          ? 'var(--color-primary)'
          : 'var(--color-surface-lowest)',
        border: checked ? 'none' : '1.5px solid #999',
        cursor: 'pointer',
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: checked ? 3 : 6,
          left: checked ? 27 : 7,
          width: checked ? 22 : 14,
          height: checked ? 22 : 14,
          borderRadius: '50%',
          background: checked
            ? 'var(--color-surface-lowest)'
            : 'var(--color-on-surface)',
        }}
      />
    </button>
  );

  return (
    <>
      <div style={{ marginTop: 5 }}>
        <div
          className={`toolbar ${showToolbar === true ? '' : 'toolbar--hidden'}`}
        >
          <button
            type="button"
            onClick={loadFile}
            className="app-button"
            title="Load Excalidraw file (.json)"
          >
            Load File
          </button>
          <span>OR</span>
          <button
            type="button"
            onClick={loadLibrary}
            className="app-button"
            title="Load Excalidraw library file (.excalidrawlib)"
          >
            Load Library
          </button>
          <span>OR</span>
          <form onSubmit={loadLink}>
            <input
              className="app-input"
              placeholder="Enter link..."
              value={link}
              title="Enter #json= link or .excalidrawlib URL"
              onChange={(e) => setLink(e.target.value)}
            />
            <button
              type="submit"
              disabled={!linkRegex.test(link)}
              title="Animate the loaded SVG"
              className="app-button"
            >
              Animate!
            </button>
          </form>
        </div>
        {!!svgList.length && (
          <div className="toolbar">
            <button
              type="button"
              onClick={togglePausedAnimations}
              className="app-button"
              title={
                paused
                  ? 'Play animation (shortcut: P or Space)'
                  : 'Pause animation (shortcut: P or Space)'
              }
            >
              {paused ? 'Play (P)' : 'Pause (P)'}
            </button>
            <button
              type="button"
              onClick={stepForwardAnimations}
              className="app-button"
              title="Advance animation to next step (shortcut: S)"
            >
              Step (S)
            </button>
            <button
              type="button"
              onClick={resetAnimations}
              className="app-button"
              title="Restart animation from beginning (shortcut: R)"
            >
              Reset (R)
            </button>
            
            {/* Speed Control */}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => setAnimationSpeed(0.5)}
                className="app-button"
                style={{
                  backgroundColor:
                    animationSpeed === 0.5 ? 'var(--color-primary)' : undefined,
                }}
                title="Slow speed (0.5x)"
              >
                0.5x
              </button>
              <button
                type="button"
                onClick={() => setAnimationSpeed(1)}
                className="app-button"
                style={{
                  backgroundColor:
                    animationSpeed === 1 ? 'var(--color-primary)' : undefined,
                }}
                title="Normal speed (1x)"
              >
                1x
              </button>
              <button
                type="button"
                onClick={() => setAnimationSpeed(2)}
                className="app-button"
                style={{
                  backgroundColor:
                    animationSpeed === 2 ? 'var(--color-primary)' : undefined,
                }}
                title="Fast speed (2x)"
              >
                2x
              </button>
              <span style={{ fontSize: '0.9rem', color: '#666' }}>
                {animationSpeed.toFixed(2)}x
              </span>
            </div>

            {/* Fullscreen & PiP & pointer/grid/zoom controls */}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                type="button"
                onClick={() => {
                  if (!document.fullscreenElement) {
                    document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
                  } else {
                    document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
                  }
                }}
                className="app-button"
                title="Toggle Fullscreen (shortcut: F)"
              >
                {isFullscreen ? 'Exit Full' : 'Fullscreen'}
              </button>

              <button
                type="button"
                onClick={() => {
                  // toggle PiP: create floating panel with cloned svgs
                  if (pipOpen) {
                    if (pipRef.current) {
                      pipRef.current.remove();
                      pipRef.current = null;
                    }
                    setPipOpen(false);
                    return;
                  }
                  const pip = document.createElement('div');
                  pipRef.current = pip;
                  Object.assign(pip.style, {
                    position: 'fixed',
                    right: '12px',
                    bottom: '12px',
                    width: '320px',
                    height: '180px',
                    zIndex: '99999',
                    background: 'var(--color-surface)',
                    border: '1px solid rgba(0,0,0,0.12)',
                    borderRadius: '6px',
                    overflow: 'hidden',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
                  });
                  const header = document.createElement('div');
                  header.style.cssText = 'display:flex;justify-content:flex-end;padding:4px;background:transparent;';
                  const closeBtn = document.createElement('button');
                  closeBtn.textContent = '✕';
                  closeBtn.onclick = () => {
                    if (pipRef.current) pipRef.current.remove();
                    pipRef.current = null;
                    setPipOpen(false);
                  };
                  header.appendChild(closeBtn);
                  pip.appendChild(header);
                  const content = document.createElement('div');
                  content.style.cssText = 'width:100%;height:calc(100% - 28px);overflow:hidden;display:flex;align-items:center;justify-content:center;background:transparent;';
                  // clone svgs
                  svgList.forEach(({ svg }) => {
                    const cloned = svg.cloneNode(true) as SVGSVGElement;
                    cloned.style.width = '100%';
                    cloned.style.height = '100%';
                    cloned.style.display = 'block';
                    content.appendChild(cloned);
                  });
                  pip.appendChild(content);
                  document.body.appendChild(pip);
                  setPipOpen(true);
                }}
                className="app-button"
                title="Toggle Picture-in-Picture"
              >
                PiP
              </button>



              <button
                type="button"
                onClick={() => setShowGrid((s) => !s)}
                className="app-button"
                title="Toggle grid overlay"
              >
                {showGrid ? 'Grid On' : 'Grid'}
              </button>

              <div style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(0.25, +(z - 0.1).toFixed(2)))}
                  className="app-button"
                  title="Zoom out"
                >
                  -
                </button>
                <span style={{ fontSize: '0.9rem' }}>{zoomLevel.toFixed(2)}x</span>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(3, +(z + 0.1).toFixed(2)))}
                  className="app-button"
                  title="Zoom in"
                >
                  +
                </button>
                <button
                  type="button"
                  onClick={() => setZoomLevel(1)}
                  className="app-button"
                  title="Reset zoom"
                >
                  Reset
                </button>
              </div>
            </div>

            {/* Loop Toggle */}
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <Toggle
                checked={loopAnimation}
                onChange={() => setLoopAnimation(!loopAnimation)}
                ariaLabel={loopAnimation ? 'Disable loop' : 'Enable loop'}
                title={loopAnimation ? 'Loop enabled' : 'Loop disabled'}
              />
              <span style={{ fontSize: '0.9rem' }}>Loop</span>
            </div>

            {/* Frame Counter */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '4px 8px',
                backgroundColor: 'var(--color-surface-lowest)',
                borderRadius: '4px',
                fontSize: '0.9rem',
              }}
            >
              <span>
                {Math.floor(currentTime)}ms / {Math.floor(totalDuration)}ms
              </span>
            </div>
            
            <button
              type="button"
              onClick={hideToolbar}
              className="app-button"
              title="Hide toolbar (shortcut: Q)"
            >
              Hide Toolbar (Q)
            </button>
            <button
              type="button"
              onClick={() => {
                setExportTheme(theme);
                setShowExport(true);
              }}
              className="app-button"
              title="Export current animation as SVG file"
            >
              Export to SVG
            </button>
            <button
              type="button"
              onClick={generateShareableLink}
              className="app-button"
              title="Generate shareable link and copy to clipboard"
            >
              Share Link
            </button>
            <button
              type="button"
              onClick={generateEmbedCode}
              className="app-button"
              title="Generate embed iframe code and copy to clipboard"
            >
              Embed Code
            </button>
            <button
              type="button"
              onClick={exportToWebm}
              disabled={processing}
              className="app-button"
              title={
                webmData
                  ? 'Export animation as WebM video file'
                  : 'Prepare animation for WebM export'
              }
            >
              {processing
                ? 'Processing...'
                : webmData
                  ? 'Export to WebM'
                  : 'Prepare WebM'}
            </button>
          </div>
        )}
        <GitHubCorner
          link="https://github.com/dai-shi/excalidraw-animate"
          size={40}
        />
      </div>
      {showExport && (
        <div
          role="presentation"
          className="modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowExport(false);
          }}
        >
          <div role="dialog" className="modal-panel">
            <h3
              style={{
                margin: 0,
                marginBottom: '0.75rem',
                fontWeight: 800,
                fontSize: '1.1rem',
                textAlign: 'left',
              }}
            >
              Export to SVG
            </h3>
            <div className="modal-row">
              <div style={{ fontWeight: 600 }}>Background</div>
              <Toggle
                checked={exportBackground}
                onChange={() => setExportBackground(!exportBackground)}
                ariaLabel="Toggle background"
                title={
                  exportBackground
                    ? 'Background enabled'
                    : 'Background disabled'
                }
              />
            </div>
            <div className="modal-row">
              <div style={{ fontWeight: 600 }}>Dark mode</div>
              <Toggle
                checked={exportTheme === 'dark'}
                onChange={() =>
                  setExportTheme(exportTheme === 'dark' ? 'light' : 'dark')
                }
                ariaLabel="Toggle dark mode"
                title={exportTheme === 'dark' ? 'Dark mode' : 'Light mode'}
              />
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="app-button app-button--primary"
                onClick={exportToSvg}
                onClickCapture={() => {
                  exportToSvg();
                  setShowExport(false);
                }}
                title="Export with current settings to SVG"
              >
                Export
              </button>
            </div>
          </div>
        </div>
      )}
      {showExportModal && processing && progress !== null && (
        <div
          role="presentation"
          className="modal-overlay"
          onClick={(e) => {
            // allow closing by clicking the overlay if not processing
            if (!processing) setShowExportModal(false);
          }}
        >
          <div role="dialog" className="modal-panel" style={{ minWidth: 500, maxWidth: 600 }}>
            <h3
              style={{
                margin: 0,
                marginBottom: '0.75rem',
                fontWeight: 800,
                fontSize: '1.1rem',
                textAlign: 'left',
              }}
            >
              {progressLabel ?? 'Export in Progress'}
            </h3>
            <div style={{ marginBottom: '1rem' }}>
              <div style={{ fontSize: '0.85rem', marginBottom: 4, color: '#666' }}>
                {progress}% Complete
              </div>
              <div style={{ width: '100%', height: 12, background: '#eee', borderRadius: 6, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${progress}%`,
                    height: '100%',
                    background: 'var(--color-primary)',
                    transition: 'width 150ms linear',
                  }}
                />
              </div>
            </div>
            
            {/* Logs section */}
            <div style={{
              backgroundColor: 'var(--color-surface-mid)',
              borderRadius: 6,
              padding: '0.75rem',
              maxHeight: 200,
              overflowY: 'auto',
              marginBottom: '1rem',
              fontSize: '0.8rem',
              fontFamily: 'monospace',
              color: 'var(--color-on-surface)',
            }}>
              {exportLogs.length === 0 ? (
                <div style={{ opacity: 0.5 }}>Waiting for logs...</div>
              ) : (
                exportLogs.map((log, i) => (
                  <div key={i} style={{ marginBottom: 4 }}>
                    {log}
                  </div>
                ))
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="app-button"
                onClick={() => {
                  const ev = new CustomEvent('excalidraw-animate-cancel');
                  window.dispatchEvent(ev);
                }}
                title="Cancel export"
              >
                Cancel
              </button>
              {!processing && (
                <button
                  type="button"
                  className="app-button app-button--primary"
                  onClick={() => setShowExportModal(false)}
                  title="Close"
                >
                  Close
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default Toolbar;
