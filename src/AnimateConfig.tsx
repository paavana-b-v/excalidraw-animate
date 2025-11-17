import type { ChangeEvent } from 'react';
import { useState } from 'react';
import type {
  AppState,
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';

export type Drawing = {
  elements: readonly ExcalidrawElement[];
  appState: AppState;
  files: BinaryFiles | null;
};

const loadAnimateOptions = (): {
  pointerImg: string | undefined;
  pointerWidth: string | undefined;
  pointerHeight: string | undefined;
} => {
  const hash = window.location.hash.slice(1);
  const searchParams = new URLSearchParams(hash);
  return {
    pointerImg: searchParams.get('pointerImg') || undefined,
    pointerWidth: searchParams.get('pointerWidth') || undefined,
    pointerHeight: searchParams.get('pointerHeight') || undefined,
  };
};

const saveAnimateOption = (
  name: 'pointerImg' | 'pointerWidth' | 'pointerHeight',
  value: string,
) => {
  const hash = window.location.hash.slice(1);
  const searchParams = new URLSearchParams(hash);
  searchParams.set(name, value);
  window.location.hash = searchParams.toString();
};

const extractNumberFromId = (id: string, key: string) => {
  const match = id.match(new RegExp(`${key}:(-?\\d+)`));
  return match === null ? undefined : Number(match[1]) || 0;
};

const applyNumberInId = (
  drawing: Drawing,
  ids: string[],
  key: string,
  value: number,
): Drawing => {
  const selectedElementIds = { ...drawing.appState.selectedElementIds };
  const elements = drawing.elements.map((element) => {
    const { id } = element;
    if (!ids.includes(id)) {
      return element;
    }
    let newId: string;
    const match = id.match(new RegExp(`${key}:(-?\\d+)`));
    if (match) {
      newId = id.replace(new RegExp(`${key}:(-?\\d+)`), `${key}:${value}`);
    } else {
      newId = id + `-${key}:${value}`;
    }
    if (id === newId) {
      return element;
    }
    selectedElementIds[newId] = selectedElementIds[id];
    delete selectedElementIds[id];
    return { ...element, id: newId };
  });
  return {
    elements,
    appState: {
      ...drawing.appState,
      selectedElementIds,
    },
    files: drawing.files,
  };
};

export const AnimateConfig = ({
  drawing,
  api,
}: {
  drawing: Drawing;
  api: ExcalidrawImperativeAPI;
}) => {
  const [emojiSize, setEmojiSize] = useState<number>(80);
  const [emojiRotation, setEmojiRotation] = useState<number>(0);
  
  const emojis = [
    '😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃',
    '😉','😊','😇','🥰','😍','🤩','😘','😗','😚','😙',
    '😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔',
    '🤐','🤨','😐','😑','😶','😏','😒','🙄','😬','🤥',
    '😌','😔','😪','🤤','😴','😷','🤒','🤕','🤢','🤮',
    '🤧','🥵','🥶','🥴','😵','🤯','🤠','🥳','😎','🤓',
    '🧐','😕','😟','🙁','☹️','😮','😯','😲','😳','🥺',
    '😦','😧','😨','😰','😥','😢','😭','😱','😖','😣',
    '😞','😓','😩','😫','🥱','😤','😡','😠','🤬','😈',
    '👿','💀','☠️','💩','🤡','👹','👺','👻','👽','👾',
    '🤖','😺','😸','😹','😻','😼','😽','🙀','😿','😾',
    '❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔',
    '❣️','💕','💞','💓','💗','💖','💘','💝','💟','🔥',
    '✨','💫','⭐','🌟','✔️','✅','❌','❓','❗','💯',
    '🎉','🎊','🎈','🎁','🎂','🎀','🎃','🎄','🎆','🎇',
    '🧨','✨','🎋','🎍','🎎','🎏','🎐','🎑','🧧','🎗️',
    '🎟️','🎫','🎖️','🏆','🏅','🥇','🥈','🥉','⚽','⚾',
    '🏀','🏐','🏈','🏉','🎾','🥏','🎳','🏏','🏑','🏒',
    '🍕','🍔','🍟','🌭','🍿','🧈','🧇','🥞','🧀','🍖',
    '☕','🍵','🧃','🥤','🍺','🍻','🥂','🍷','🥃','🍸',
    '🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯',
    '🦁','🐮','🐷','🐸','🐵','🐔','🐧','🐦','🐤','🦆',
    '🌸','🌺','🌻','🌷','🌹','🥀','🏵️','💐','🌼','🌾',
    '👍','👎','👊','✊','🤛','🤜','🤞','✌️','🤟','🤘',
    '👌','🤏','👈','👉','👆','👇','☝️','✋','🤚','🖐️',
    '💪','🦾','🦿','🦵','🦶','👂','🦻','👃','🧠','🦷'
  ];

  const defaultAnimateOptions = loadAnimateOptions();
  const selectedIds = Object.keys(
    drawing.appState.selectedElementIds ?? {},
  ).filter(
    (id) =>
      drawing.appState.selectedElementIds[id] &&
      drawing.elements.some((element) => element.id === id),
  );

  const animateOrderSet = new Set<number | undefined>();
  selectedIds.forEach((id) => {
    animateOrderSet.add(extractNumberFromId(id, 'animateOrder'));
  });
  const onChangeAnimateOrder = (e: ChangeEvent<HTMLInputElement>) => {
    const value = Math.floor(Number(e.target.value));
    if (Number.isFinite(value)) {
      api.updateScene(
        applyNumberInId(drawing, selectedIds, 'animateOrder', value),
      );
    }
  };
  const animateOrderDisabled = !animateOrderSet.size;

  const animateDurationSet = new Set<number | undefined>();
  selectedIds.forEach((id) => {
    animateDurationSet.add(extractNumberFromId(id, 'animateDuration'));
  });
  const onChangeAnimateDuration = (e: ChangeEvent<HTMLInputElement>) => {
    const value = Math.floor(Number(e.target.value));
    if (Number.isFinite(value)) {
      api.updateScene(
        applyNumberInId(drawing, selectedIds, 'animateDuration', value),
      );
    }
  };
  const animateDurationDisabled = !animateDurationSet.size;

  const onChangeAnimatePointerText = (e: ChangeEvent<HTMLInputElement>) => {
    saveAnimateOption('pointerImg', e.target.value);
  };

  const onChangeAnimatePointerFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files && e.target.files[0];
    if (!file) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        saveAnimateOption('pointerImg', reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const onChangeAnimatePointerWidth = (e: ChangeEvent<HTMLInputElement>) => {
    saveAnimateOption('pointerWidth', e.target.value);
  };

  const insertEmoji = (emoji: string) => {
    const id = `emoji-${Date.now()}`;
    const width = emojiSize;
    const height = emojiSize;
    const x = (drawing.appState.width || 800) / 2 - width / 2 + (drawing.appState.scrollX || 0);
    const y = (drawing.appState.height || 600) / 2 - height / 2 + (drawing.appState.scrollY || 0);
    const newEl: any = {
      id,
      type: 'text',
      x,
      y,
      strokeColor: '#000000',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 1,
      strokeStyle: 'solid',
      roundness: null,
      roughness: 1,
      opacity: 100,
      width,
      height,
      angle: (emojiRotation || 0) * (Math.PI / 180),
      seed: Math.floor(Math.random() * 100000),
      version: 1,
      versionNonce: Math.floor(Math.random() * 10000000),
      index: null,
      isDeleted: false,
      groupIds: [],
      frameId: null,
      boundElements: null,
      updated: Date.now(),
      link: null,
      locked: false,
      customData: {},
      fontSize: Math.max(12, Math.floor(width * 0.6)),
      fontFamily: 'Virgil',
      text: emoji,
      textAlign: 'center',
      verticalAlign: 'middle',
      containerId: null,
      originalText: emoji,
      autoResize: false,
      lineHeight: 1.2,
    };

    const newElements = [...drawing.elements, newEl];
    const selectedElementIds: any = { ...(drawing.appState.selectedElementIds || {}) };
    Object.keys(selectedElementIds).forEach((k) => delete selectedElementIds[k]);
    selectedElementIds[id] = true;
    api.updateScene({ elements: newElements, appState: { ...drawing.appState, selectedElementIds } });
  };

  return (
    <div
      className="animate-config"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        fontSize: 14,
      }}
    >
      {/* Animation Section */}
      <div style={{ fontWeight: 'bold', marginBottom: 4 }}>Animation</div>

      <div style={{ opacity: animateOrderDisabled ? 0.3 : 1.0 }}>
        Order:{' '}
        {animateOrderSet.size > 1 ? (
          <span style={{ opacity: 0.5 }}>(Mixed values – cannot edit)</span>
        ) : (
          <input
            className="app-input"
            type="number"
            disabled={animateOrderDisabled}
            value={
              (animateOrderSet.size === 1 &&
                animateOrderSet.values().next().value) ||
              0
            }
            onChange={onChangeAnimateOrder}
            style={{ width: 50, minWidth: 50 }}
            title="Set animation order"
          />
        )}
      </div>

      <div style={{ opacity: animateDurationDisabled ? 0.3 : 1.0 }}>
        Duration:{' '}
        {animateDurationSet.size > 1 ? (
          <span style={{ opacity: 0.5 }}>(Mixed values – cannot edit)</span>
        ) : (
          <>
            <input
              className="app-input"
              disabled={animateDurationDisabled}
              value={
                (animateDurationSet.size === 1 &&
                  animateDurationSet.values().next().value) ||
                ''
              }
              onChange={onChangeAnimateDuration}
              placeholder="Default"
              style={{ width: 50, minWidth: 50 }}
              title="Set animation duration in milliseconds"
            />{' '}
            ms
          </>
        )}
      </div>

      {/* Pointer Section */}
      <div style={{ fontWeight: 'bold', margin: '8px 0 4px' }}>Pointer</div>

      <div
        style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}
      >
        <input
          className="app-input"
          defaultValue={defaultAnimateOptions.pointerImg || ''}
          onChange={onChangeAnimatePointerText}
          placeholder="Enter URL or choose a File..."
          title="Enter an image URL or choose a file for the pointer"
        />
        <input
          id="pointerFile"
          type="file"
          accept="image/*"
          onChange={onChangeAnimatePointerFile}
          style={{ display: 'none' }}
        />
        <label
          htmlFor="pointerFile"
          className="app-button"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
          }}
          title="Upload an image file for the pointer"
        >
          File...
        </label>
      </div>

      <div>
        Width:{' '}
        <input
          className="app-input"
          defaultValue={defaultAnimateOptions.pointerWidth || ''}
          onChange={onChangeAnimatePointerWidth}
          placeholder="Default"
          style={{ width: 50, minWidth: 50 }}
          title="Enter pointer width in pixels"
        />{' '}
        px
      </div>

      {/* Emoji Section */}
      <div style={{ fontWeight: 'bold', margin: '12px 0 4px' }}>Emojis</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <div>
          Size:{' '}
          <input
            className="app-input"
            type="number"
            value={emojiSize}
            onChange={(e) => setEmojiSize(Math.max(12, Number(e.target.value) || 12))}
            style={{ width: 70 }}
            title="Default emoji size in pixels"
          />
          px
        </div>
        <div>
          Rotation:{' '}
          <input
            className="app-input"
            type="number"
            value={emojiRotation}
            onChange={(e) => setEmojiRotation(Number(e.target.value) || 0)}
            style={{ width: 70 }}
            title="Default emoji rotation in degrees"
          />
          °
        </div>
      </div>

      <div 
        style={{ 
          display: 'flex', 
          flexWrap: 'wrap', 
          gap: 4, 
          maxWidth: 220,
          maxHeight: 200,
          overflowY: 'scroll',
          padding: 8,
          border: '1px solid #ddd',
          borderRadius: 4,
          backgroundColor: '#f9f9f9',
          scrollbarWidth: 'thin',
          scrollbarColor: '#888 #f1f1f1'
        } as any}
      >
        {emojis.map((emoji) => (
          <button
            key={emoji}
            onClick={() => insertEmoji(emoji)}
            style={{ 
              fontSize: 16, 
              padding: 4, 
              cursor: 'pointer', 
              border: '1px solid #ddd', 
              borderRadius: 3, 
              background: 'white',
              width: 32,
              height: 32,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'transform 0.1s, background 0.1s'
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.transform = 'scale(1.1)';
              e.currentTarget.style.background = '#f0f0f0';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'scale(1)';
              e.currentTarget.style.background = 'white';
            }}
            title={`Insert ${emoji}`}
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
};
