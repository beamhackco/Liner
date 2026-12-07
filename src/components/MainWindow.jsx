import React, { useEffect, useMemo, useRef, useState } from 'react';
import { STYLES, STYLE_FAMILIES, FONTS } from '../data/stylesCatalog';
import LyricStage from '../styles/LyricStage';
import { FLOW_THEME_LIST } from '../styles/flowThemes';
import { FlowThemeEmoji } from '../styles/flowEmoji';
import { Icon } from './Icons';
import AmbientRimLight from './AmbientRimLight';
import { labelPalette, greenLabel, LINER_GREEN_COLORS } from '../utils/labelPalette';

const NAV_ITEMS = [
  { id: 'size', label: 'Size' },
  { id: 'font', label: 'Font' },
  { id: 'lockscreen', label: 'Lock screen' },
  { id: 'ambient', label: 'Light' },
  { id: 'aesthetics', label: 'Colors' },
  { id: 'emoji', label: 'Emoji' },
];

const RIM_PRESETS = [
  { id: 'emerald', label: 'Emerald', primary: '#36f07a', secondary: '#d4a93a' },
  { id: 'starboy', label: 'Starboy', primary: '#ff2634', secondary: '#1f4dff' },
  { id: 'ember', label: 'Ember', primary: '#ff5a2b', secondary: '#6a2cf5' },
  { id: 'aurora', label: 'Aurora', primary: '#00e5ff', secondary: '#5b4bff' },
  { id: 'sunset', label: 'Sunset', primary: '#ff2f92', secondary: '#ff8a2b' },
];

const RIM_GRADIENT_MODES = [
  { id: 'two', label: '2 Colors' },
  { id: 'one', label: '1 Color' },
  { id: 'spectrum', label: 'Spectrum' },
];

const RIM_ANIM_MODES = [
  { id: 'music', label: 'Music Sync' },
  { id: 'idle', label: 'Idle Flow' },
  { id: 'static', label: 'Steady' },
];

/* First user-perceived character of what was typed or pasted (keeps flags, skin tones, ZWJ sequences whole). */
function firstGrapheme(text) {
  const t = (text || '').trim();
  if (!t) return '';
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)[Symbol.iterator]().next();
    return seg.value ? seg.value.segment : '';
  }
  return Array.from(t)[0] || '';
}

const STYLE_INDEX = STYLE_FAMILIES.map((family) => ({
  family,
  styles: STYLES.filter((s) => s.family === family.id),
})).filter((row) => row.styles.length > 0);

const FAMILY_BY_ID = Object.fromEntries(STYLE_FAMILIES.map((f) => [f.id, f]));

const DEFAULT_STYLE_ID = 'flow';

/* A style matches the find box on its name, its family, or words in its description. */
function styleMatches(style, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const fam = FAMILY_BY_ID[style.family];
  const hay = `${style.name} ${fam ? `${fam.label} ${fam.tagline}` : ''} ${style.description}`.toLowerCase();
  return q.split(/\s+/).every((part) => hay.includes(part));
}

export default function MainWindow({
  state,
  clockSource,
  activeLines,
  activePalette,
  rimColors,
  trackTitle,
  trackArtist,
  trackArtwork,
  trackDurationMs,
  usingDemo,
  onUpdateSettings,
  onNudgeTiming,
  onRefreshMedia,
  onToggleAmbient,
  onWindowAction,
}) {
  const { settings, media, lyrics, timingOffsetMs, displays } = state;
  const ambientLight = settings.ambientLight || {
    enabled: false,
    gradientMode: 'two',
    animationMode: 'music',
    speed: 100,
    thickness: 38,
    glow: 82,
    balance: 60,
    overrideColors: false,
    primaryColor: '#36f07a',
    secondaryColor: '#d4a93a',
    showOnDesktop: true,
    showOnLockScreen: true,
  };
  const updateAmbientLight = (patch) => onUpdateSettings({ ambientLight: patch });
  const [openPanel, setOpenPanel] = useState(null); // 'size' | 'font' | 'lockscreen' | 'aesthetics' | 'player' | null
  // The stage always shows the style in use. Kept locally too so a click shows at once, before
  // the round trip to the Rust side comes back, and follows changes made from the tray.
  const [shownStyleId, setShownStyleId] = useState(settings.selectedStyle || DEFAULT_STYLE_ID);
  // The same, but current even between renders (two clicks inside one frame see each other).
  const shownStyleRef = useRef(shownStyleId);
  // The style asked for last, until Rust confirms it. Older replies that arrive in the meantime
  // are ignored, so quick clicks never bounce the stage back to an earlier choice.
  const awaitedStyleId = useRef(null);
  // The style used before the last change, for "Back to …".
  const [previousStyleId, setPreviousStyleId] = useState(null);
  useEffect(() => {
    const saved = settings.selectedStyle;
    if (!saved) return;
    if (awaitedStyleId.current && saved !== awaitedStyleId.current) return;
    awaitedStyleId.current = null;
    shownStyleRef.current = saved;
    setShownStyleId(saved);
  }, [settings.selectedStyle]);

  // The style list can fold away to give the stage room; saved with the other settings.
  const stylesHidden = Boolean(settings.stylesHidden);
  const hideStylesRef = useRef(null);
  const showStylesRef = useRef(null);
  const focusAfterToggle = useRef(false);
  const setStylesHidden = (hidden) => {
    focusAfterToggle.current = true;
    onUpdateSettings({ stylesHidden: hidden });
  };
  // The button that was pressed disappears, so hand keyboard focus to the one that replaces it.
  useEffect(() => {
    if (!focusAfterToggle.current) return;
    focusAfterToggle.current = false;
    (stylesHidden ? showStylesRef : hideStylesRef).current?.focus();
  }, [stylesHidden]);
  const [query, setQuery] = useState('');
  const [hoverId, setHoverId] = useState(null);
  const findRef = useRef(null);

  // Liner green by default; set to "Album cover", the whole window is dyed from the cover and
  // re-dyes (with a crossfade) on every song.
  const coverDye = settings.windowTheme === 'cover';
  const dye = useMemo(
    () => (coverDye ? labelPalette(activePalette.highlight) : greenLabel()),
    [coverDye, activePalette.highlight]
  );

  const currentStyle =
    STYLES.find((s) => s.id === shownStyleId) || STYLES.find((s) => s.id === DEFAULT_STYLE_ID) || STYLES[0];
  const currentIdx = STYLES.indexOf(currentStyle);
  const previousStyle = previousStyleId && previousStyleId !== currentStyle.id
    ? STYLES.find((s) => s.id === previousStyleId) || null
    : null;
  const isPinned = (settings.pinnedStyles || []).includes(currentStyle.id);

  const togglePanel = (name) => setOpenPanel((prev) => (prev === name ? null : name));

  const matching = useMemo(() => STYLES.filter((s) => styleMatches(s, query)), [query]);

  // One click uses a style: it goes on the stage and on the lock screen together.
  const handleSelectStyle = (styleId) => {
    const from = shownStyleRef.current;
    if (styleId === from) return;
    shownStyleRef.current = styleId;
    setPreviousStyleId(from);
    setShownStyleId(styleId);
    awaitedStyleId.current = styleId;
    Promise.resolve(onUpdateSettings({ selectedStyle: styleId })).finally(() => {
      if (awaitedStyleId.current === styleId) awaitedStyleId.current = null;
    });
  };

  // The arrows step through the styles the find box shows (all of them when it's empty).
  const stepStyle = (delta) => {
    const list = matching.length ? matching : STYLES;
    const at = list.findIndex((s) => s.id === shownStyleRef.current);
    const nextIdx = at < 0 ? (delta > 0 ? 0 : list.length - 1) : (at + delta + list.length) % list.length;
    handleSelectStyle(list[nextIdx].id);
  };

  const handleTogglePin = (styleId) => {
    const current = settings.pinnedStyles || [];
    const next = current.includes(styleId)
      ? current.filter((id) => id !== styleId)
      : [...current, styleId];
    onUpdateSettings({ pinnedStyles: next });
  };

  // Keyboard: arrows change the style, / or Ctrl+F finds, Esc clears the find box.
  const keyState = useRef({});
  keyState.current = { stepStyle, openPanel, stylesHidden };
  useEffect(() => {
    const onKey = (e) => {
      const k = keyState.current;
      const tag = (e.target && e.target.tagName) || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.target === findRef.current) {
        if (e.key === 'Escape') {
          setQuery('');
          findRef.current.blur();
        } else if (e.key === 'Enter') {
          findRef.current.blur();
        }
        return;
      }
      if (typing || k.openPanel) return;
      if ((e.key === '/' || (e.key.toLowerCase() === 'f' && (e.ctrlKey || e.metaKey))) && !k.stylesHidden) {
        e.preventDefault();
        findRef.current && findRef.current.focus();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (tag === 'BUTTON' && e.target.closest('.credits')) return;
        e.preventDefault();
        k.stepStyle(e.key === 'ArrowRight' ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const linerStyle = STYLES.find((s) => s.id === hoverId) || null;

  const playerSynced = media.connected && media.playbackStatus === 'Playing';
  const statusClass = playerSynced ? 'is-synced' : media.connected ? 'is-connected' : '';
  // Only a real song earns a line in the bar; the Demo toggle and player status cover the rest.
  const nowPlaying =
    !usingDemo && media.title ? (media.artist ? `${media.title} by ${media.artist}` : media.title) : '';

  const renderPanel = (name) => {
    if (openPanel !== name) return null;
    return (
      <div
        className={`popover-panel popover-${name} ${name === 'player' ? 'align-right' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        {name === 'size' && (
          <div className="panel-body">
            <div className="panel-row-between">
              <span className="panel-title">Lyric size</span>
              <span className="panel-value tnum">{Math.round(settings.fontScale)}%</span>
            </div>
            <div className="size-slider-row">
              <span className="size-a-sm">A</span>
              <input
                type="range"
                min="65"
                max="155"
                value={settings.fontScale}
                aria-label="Lyric size"
                onChange={(e) => onUpdateSettings({ fontScale: Number(e.target.value) })}
              />
              <span className="size-a-lg">A</span>
            </div>
            <div>
              <button className="btn-outline" onClick={() => onUpdateSettings({ fontScale: 100 })}>
                Reset to 100%
              </button>
            </div>
          </div>
        )}

        {name === 'font' && (
          <div className="panel-body">
            <div className="panel-title">Lyric typeface</div>
            <div className="font-list">
              {FONTS.map((f) => {
                const active = settings.fontFamily === f.id;
                return (
                  <button
                    key={f.id}
                    className={`font-item ${active ? 'is-active' : ''}`}
                    style={{ fontFamily: f.css }}
                    aria-pressed={active}
                    onClick={() => onUpdateSettings({ fontFamily: f.id })}
                  >
                    <span>{f.label}</span>
                    {active && <Icon name="check" />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {name === 'lockscreen' && (
          <div className="panel-body">
            <div className="panel-title">Lock screen and overlay</div>

            <div>
              <label className="toggle-row">
                <div>
                  <div className="toggle-label">Show lyrics while unlocked</div>
                  <div className="toggle-sub">Transparent click-through desktop overlay</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settings.showWhileUnlocked)}
                  onChange={(e) => onUpdateSettings({ showWhileUnlocked: e.target.checked })}
                />
              </label>

              <label className="toggle-row">
                <div>
                  <div className="toggle-label">Keep the screen awake</div>
                  <div className="toggle-sub">Prevent display sleep while music is playing</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settings.keepScreenAwake)}
                  onChange={(e) => onUpdateSettings({ keepScreenAwake: e.target.checked })}
                />
              </label>

              <label className="toggle-row">
                <div>
                  <div className="toggle-label">Ambient screen when idle</div>
                  <div className="toggle-sub">
                    Fullscreen lyrics after <span className="tnum">{settings.idleSeconds || 60}</span> seconds idle
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(settings.autoAmbientOnIdle)}
                  onChange={(e) => onUpdateSettings({ autoAmbientOnIdle: e.target.checked })}
                />
              </label>
            </div>

            <div className="panel-divider" />
            <div className="panel-subtitle">Show on displays</div>
            <div className="display-list">
              {displays.map((d) => (
                <label key={d.id} className="toggle-row compact">
                  <div>
                    <div className="toggle-label">{d.label}</div>
                    <div className="toggle-sub tnum">
                      {d.width}×{d.height}
                      {d.isPrimary ? ', primary' : ''}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(d.enabled)}
                    onChange={(e) =>
                      onUpdateSettings({
                        enabledDisplays: { [d.id]: e.target.checked },
                      })
                    }
                  />
                </label>
              ))}
            </div>

            <p className="panel-note">
              Windows keeps the Win+L lock screen sealed. Press <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>L</kbd> or turn
              on the idle option for fullscreen lyrics instead.
            </p>
          </div>
        )}

        {name === 'ambient' && (
          <div className="panel-body">
            <div className="panel-row-between">
              <span className="panel-title">Ambient light</span>
              <button
                className={`rim-status-pill ${ambientLight.enabled ? 'is-active' : ''}`}
                aria-pressed={Boolean(ambientLight.enabled)}
                onClick={() => updateAmbientLight({ enabled: !ambientLight.enabled })}
              >
                <span className="rim-status-dot" aria-hidden="true" />
                {ambientLight.enabled ? 'Active' : 'Off'}
              </button>
            </div>

            <div className="rim-control-group">
              <span className="rim-field-label">Gradient</span>
              <div className="rim-segmented" role="group" aria-label="Gradient mode">
                {RIM_GRADIENT_MODES.map((m) => (
                  <button
                    key={m.id}
                    className={`rim-seg-btn ${(ambientLight.gradientMode || 'two') === m.id ? 'is-active' : ''}`}
                    aria-pressed={(ambientLight.gradientMode || 'two') === m.id}
                    onClick={() => updateAmbientLight({ gradientMode: m.id })}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rim-control-group">
              <span className="rim-field-label">Animation</span>
              <div className="rim-segmented" role="group" aria-label="Animation mode">
                {RIM_ANIM_MODES.map((m) => (
                  <button
                    key={m.id}
                    className={`rim-seg-btn ${(ambientLight.animationMode || 'music') === m.id ? 'is-active' : ''}`}
                    aria-pressed={(ambientLight.animationMode || 'music') === m.id}
                    onClick={() => updateAmbientLight({ animationMode: m.id })}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {(ambientLight.animationMode || 'music') !== 'static' && (
              <div className="rim-slider-stack">
                <div className="panel-row-between">
                  <span className="rim-field-label">Speed</span>
                  <span className="panel-value tnum">
                    {((ambientLight.speed ?? 100) / 100).toFixed(2).replace(/0$/, '')}×
                  </span>
                </div>
                <input
                  type="range"
                  min="15"
                  max="300"
                  step="5"
                  value={ambientLight.speed ?? 100}
                  aria-label="Ambient rim orbit speed"
                  onChange={(e) => updateAmbientLight({ speed: Number(e.target.value) })}
                />
              </div>
            )}

            <div className="rim-slider-stack">
              <div className="panel-row-between">
                <span className="rim-field-label">Thickness</span>
                <span className="panel-value tnum">{Math.round(ambientLight.thickness ?? 38)}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="100"
                value={ambientLight.thickness ?? 38}
                aria-label="Ambient rim thickness"
                onChange={(e) => updateAmbientLight({ thickness: Number(e.target.value) })}
              />
            </div>

            <div className="rim-slider-stack">
              <div className="panel-row-between">
                <span className="rim-field-label">Glow</span>
                <span className="panel-value tnum">{Math.round(ambientLight.glow ?? 82)}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="100"
                value={ambientLight.glow ?? 82}
                aria-label="Ambient rim glow"
                onChange={(e) => updateAmbientLight({ glow: Number(e.target.value) })}
              />
            </div>

            {(ambientLight.gradientMode || 'two') === 'two' && (
              <div className="rim-slider-stack">
                <div className="panel-row-between">
                  <span className="rim-field-label">Color balance</span>
                  <span className="panel-value tnum">
                    {Math.round(ambientLight.balance ?? 60)}% / {100 - Math.round(ambientLight.balance ?? 60)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="20"
                  max="80"
                  value={ambientLight.balance ?? 60}
                  aria-label="Primary and secondary color balance"
                  onChange={(e) => updateAmbientLight({ balance: Number(e.target.value) })}
                />
              </div>
            )}

            <div className="panel-divider" />

            <label className="toggle-row compact">
              <div>
                <div className="toggle-label">Override album color</div>
                <div className="toggle-sub">Use fixed rim colors instead of cover art</div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(ambientLight.overrideColors)}
                onChange={(e) => updateAmbientLight({ overrideColors: e.target.checked })}
              />
            </label>

            {ambientLight.overrideColors ? (
              <>
                <div className="rim-color-pair">
                  <label className="rim-color-chip">
                    <input
                      type="color"
                      value={ambientLight.primaryColor || '#36f07a'}
                      onChange={(e) => updateAmbientLight({ primaryColor: e.target.value })}
                    />
                    <span>Primary</span>
                  </label>
                  {(ambientLight.gradientMode || 'two') === 'two' && (
                    <label className="rim-color-chip">
                      <input
                        type="color"
                        value={ambientLight.secondaryColor || '#d4a93a'}
                        onChange={(e) => updateAmbientLight({ secondaryColor: e.target.value })}
                      />
                      <span>Secondary</span>
                    </label>
                  )}
                </div>
                <div className="rim-presets">
                  {RIM_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      className="rim-preset-btn"
                      onClick={() =>
                        updateAmbientLight({
                          overrideColors: true,
                          primaryColor: p.primary,
                          secondaryColor: p.secondary,
                        })
                      }
                      title={`${p.label} preset`}
                    >
                      <span
                        className="rim-preset-swatch"
                        style={{ background: `linear-gradient(135deg, ${p.primary}, ${p.secondary})` }}
                      />
                      {p.label}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="rim-live-swatches">
                <span className="rim-swatch-pill">
                  <span className="rim-swatch-dot" style={{ background: rimColors?.primary }} />
                  Primary
                </span>
                {(ambientLight.gradientMode || 'two') === 'two' && (
                  <span className="rim-swatch-pill">
                    <span className="rim-swatch-dot" style={{ background: rimColors?.secondary }} />
                    Secondary
                  </span>
                )}
              </div>
            )}

            <div className="panel-divider" />

            <div>
              <label className="toggle-row compact">
                <div>
                  <div className="toggle-label">Glow on desktop edges</div>
                  <div className="toggle-sub">Click-through bezel light while working</div>
                </div>
                <input
                  type="checkbox"
                  checked={ambientLight.showOnDesktop !== false}
                  onChange={(e) => updateAmbientLight({ showOnDesktop: e.target.checked })}
                />
              </label>
              <label className="toggle-row compact">
                <div>
                  <div className="toggle-label">Glow on lock screen</div>
                  <div className="toggle-sub">Ring the fullscreen ambient lock screen</div>
                </div>
                <input
                  type="checkbox"
                  checked={ambientLight.showOnLockScreen !== false}
                  onChange={(e) => updateAmbientLight({ showOnLockScreen: e.target.checked })}
                />
              </label>
            </div>

            <p className="panel-note">
              Press <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>A</kbd> anywhere to toggle. Uses system audio output for
              beats (never your mic) and follows selected monitors in Lock screen.
            </p>
          </div>
        )}

        {name === 'aesthetics' && (
          <div className="panel-body">
            <div className="panel-title">Colors</div>
            <div className="toggle-row">
              <div>
                <div className="toggle-label">Window</div>
                <div className="toggle-sub">Liner green, or dyed from each album cover</div>
              </div>
              <div className="seg" role="group" aria-label="Window color">
                {[
                  { id: 'green', label: 'Green' },
                  { id: 'cover', label: 'Album cover' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    className="nav-btn"
                    aria-pressed={(settings.windowTheme || 'green') === opt.id}
                    onClick={() => onUpdateSettings({ windowTheme: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="toggle-row">
              <div>
                <div className="toggle-label">Lyrics match the album cover</div>
                <div className="toggle-sub">Lyric colors come from the cover instead of the wells below</div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(settings.matchAlbumCover)}
                onChange={(e) => onUpdateSettings({ matchAlbumCover: e.target.checked })}
              />
            </label>

            <div className="color-wells">
              {[
                { key: 'lyricText', label: 'Lyric text' },
                { key: 'highlight', label: 'Highlight' },
                { key: 'secondaryText', label: 'Secondary text' },
              ].map((c) => (
                <label key={c.key} className="color-row">
                  <span>{c.label}</span>
                  <input
                    type="color"
                    value={settings.colors[c.key]}
                    onChange={(e) =>
                      onUpdateSettings({
                        matchAlbumCover: false,
                        colors: { [c.key]: e.target.value },
                      })
                    }
                  />
                </label>
              ))}
            </div>

            <div>
              <button
                className="btn-outline"
                onClick={() =>
                  onUpdateSettings({
                    windowTheme: 'green',
                    matchAlbumCover: false,
                    colors: LINER_GREEN_COLORS,
                  })
                }
              >
                Reset colors
              </button>
            </div>

            <p className="panel-note">Native design phone styles keep their own colors.</p>
          </div>
        )}

        {name === 'emoji' && (
          <div className="panel-body">
            <div className="panel-row-between">
              <span className="panel-title">Emoji</span>
              <button className="btn-text" onClick={() => onUpdateSettings({ themeEmoji: Object.fromEntries(FLOW_THEME_LIST.map((t) => [t.id, 'bkc'])) })}>
                Reset all
              </button>
            </div>
            <p className="panel-note">
              Pinned to special words in the Flow style. Pick the drawing, an emoji, type or paste your own (
              <kbd>Win</kbd> + <kbd>.</kbd> opens the Windows emoji picker), or turn one off.
            </p>
            <div className="emoji-list">
              {FLOW_THEME_LIST.map((t) => {
                const choice = (settings.themeEmoji || {})[t.id] || 'bkc';
                const isCustom = choice !== 'bkc' && choice !== 'off' && !t.suggestions.includes(choice);
                const set = (value) => onUpdateSettings({ themeEmoji: { [t.id]: value } });
                return (
                  <div key={t.id} className="emoji-row">
                    <span className="emoji-preview" aria-hidden="true">
                      {choice === 'off' ? <span className="emoji-off-mark">–</span> : <FlowThemeEmoji themeId={t.id} choice={choice} size={28} />}
                    </span>
                    <div className="emoji-name">
                      <div className="toggle-label">{t.label}</div>
                      <div className="toggle-sub">{t.sample}…</div>
                    </div>
                    <div className="emoji-choices" role="group" aria-label={`${t.label} emoji`}>
                      <button
                        className="emoji-chip"
                        aria-pressed={choice === 'bkc'}
                        title="Liner drawing"
                        onClick={() => set('bkc')}
                      >
                        <FlowThemeEmoji themeId={t.id} choice="bkc" size={20} />
                      </button>
                      {t.suggestions.map((e) => (
                        <button key={e} className="emoji-chip is-char" aria-pressed={choice === e} onClick={() => set(e)}>
                          {e}
                        </button>
                      ))}
                      <input
                        className={`emoji-input ${isCustom ? 'is-active' : ''}`}
                        aria-label={`Your own ${t.label} emoji`}
                        placeholder="+"
                        value={isCustom ? choice : ''}
                        onChange={(ev) => {
                          const g = firstGrapheme(ev.target.value.replace(isCustom ? choice : '', '') || ev.target.value);
                          if (g) set(g);
                        }}
                      />
                      <button className="emoji-chip is-off" aria-pressed={choice === 'off'} title="No emoji" onClick={() => set('off')}>
                        Off
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {name === 'player' && (
          <div className="panel-body">
            <div className="panel-row-between">
              <span className="panel-title">Player</span>
              <span className="status-text">
                <span className={`status-mark ${statusClass}`} />
                {playerSynced ? 'Synced' : media.playbackStatus}
              </span>
            </div>

            <ul className="diag-checklist">
              <li className={media.connected ? 'ok' : ''}>
                <Icon name={media.connected ? 'check' : 'circle'} />
                <div>
                  <div>{media.connected ? `${media.playerName} is open` : 'No media player is open'}</div>
                  {media.detectedPlayers?.length > 0 && (
                    <div className="toggle-sub">Also found: {media.detectedPlayers.join(', ')}</div>
                  )}
                </div>
              </li>
              <li className={media.connected ? 'ok' : ''}>
                <Icon name={media.connected ? 'check' : 'circle'} />
                <div>Windows media session readable</div>
              </li>
              <li className={media.title ? 'ok' : ''}>
                <Icon name={media.title ? 'check' : 'circle'} />
                <div>
                  <div>{media.title ? `Playing “${media.title}”` : 'Waiting for track details'}</div>
                  {media.artist && <div className="toggle-sub">{media.artist}</div>}
                </div>
              </li>
              <li className={lyrics.found ? 'ok' : ''}>
                <Icon name={lyrics.found ? 'check' : lyrics.loading ? 'loader' : 'circle'} />
                <div>
                  <div>
                    {lyrics.loading
                      ? 'Searching for synced lyrics'
                      : lyrics.found
                        ? 'Lyrics found'
                        : 'No synced lyrics for this track'}
                  </div>
                  {lyrics.found && (
                    <div className="toggle-sub">
                      {lyrics.granularity === 'word-by-word' ? 'Word by word' : 'Line by line, words interpolated'}, from{' '}
                      {lyrics.file ? <span title={lyrics.file}>{lyrics.source}</span> : lyrics.source}
                    </div>
                  )}
                  {!lyrics.loading && media.title && (
                    <button
                      type="button"
                      className="text-link toggle-sub"
                      onClick={() => window.linerAPI?.openLyricsFolder?.()}
                      title="Put “Artist - Title.lrc” lyrics and a matching .jpg or .png cover in this folder"
                    >
                      {lyrics.file ? 'Open lyrics folder' : 'Add your own .lrc'}
                    </button>
                  )}
                </div>
              </li>
            </ul>

            <div className="panel-divider" />
            <div className="nudge-block">
              <div>
                <div className="toggle-label">Timing nudge</div>
                <div className="toggle-sub">Resets with the next song</div>
              </div>
              <div className="nudge-controls">
                {/* The offset is added to the playback position, so a positive nudge shows lyrics sooner. */}
                <button className="nudge-btn" onClick={() => onNudgeTiming(250)} aria-label="Show lyrics a quarter second earlier">
                  Earlier
                </button>
                <span className="nudge-readout tnum">
                  {timingOffsetMs >= 0 ? '+' : '−'}
                  {Math.abs(timingOffsetMs / 1000).toFixed(2)}s
                </span>
                <button className="nudge-btn" onClick={() => onNudgeTiming(-250)} aria-label="Show lyrics a quarter second later">
                  Later
                </button>
              </div>
            </div>

            <div>
              <button className="btn-outline" onClick={onRefreshMedia}>
                <Icon name="refresh" />
                Reconnect media helper
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`app-shell ${coverDye ? '' : 'theme-green'}`} style={dye} onClick={() => openPanel && setOpenPanel(null)}>
      <header className="topbar" data-tauri-drag-region onClick={(e) => e.stopPropagation()}>
        <div className="topbar-left" data-tauri-drag-region>
          <div className="brand-mark" data-tauri-drag-region>
            <svg className="brand-logo" viewBox="0 0 64 64" aria-hidden="true">
              <path
                fill="currentColor"
                fillRule="evenodd"
                d="M24 13a14 14 0 1 1 0 28a14 14 0 1 1 0-28Zm0 10.8a3.2 3.2 0 1 0 0 6.4a3.2 3.2 0 1 0 0-6.4Z"
              />
              <path className="brand-logo-line" d="M13 44h38a3 3 0 0 1 0 6H13a3 3 0 0 1 0-6Z" />
            </svg>
            <span className="brand-name">Liner</span>
          </div>

          <nav className="top-nav">
            {NAV_ITEMS.map((item) => (
              <div key={item.id} className="nav-anchor">
                <button
                  className={`nav-btn ${openPanel === item.id ? 'is-open' : ''}`}
                  aria-expanded={openPanel === item.id}
                  onClick={() => togglePanel(item.id)}
                >
                  {item.id === 'ambient' && ambientLight.enabled && (
                    <span
                      className="rim-nav-dot"
                      style={{ background: rimColors?.primary || '#36f07a' }}
                      aria-hidden="true"
                    />
                  )}
                  {item.label}
                </button>
                {renderPanel(item.id)}
              </div>
            ))}
          </nav>
        </div>

        <div className="topbar-right" data-tauri-drag-region>
          {nowPlaying && (
            <span className="now-playing" title={nowPlaying}>
              {nowPlaying}
            </span>
          )}

          <button
            className="nav-btn"
            aria-pressed={Boolean(settings.demoMode)}
            onClick={() => onUpdateSettings({ demoMode: !settings.demoMode })}
            title="Preview styles on the built-in demo track"
          >
            Demo
          </button>

          <div className="nav-anchor">
            <button
              className={`nav-btn ${openPanel === 'player' ? 'is-open' : ''}`}
              aria-expanded={openPanel === 'player'}
              onClick={() => togglePanel('player')}
            >
              <span className={`status-mark ${statusClass}`} />
              {media.connected ? media.playerName : 'No player'}
            </button>
            {renderPanel('player')}
          </div>

          <button
            className="btn-outline"
            onClick={() => onToggleAmbient(true)}
            title="Open the ambient lock screen (Ctrl+Shift+L)"
            aria-label="Lock screen view"
          >
            <Icon name="lock" />
            <span className="squeeze-label">Lock screen view</span>
          </button>

          <button className="icon-btn" onClick={onRefreshMedia} title="Refresh media session" aria-label="Refresh media session">
            <Icon name="refresh" />
          </button>

          <div className="win-controls">
            <button className="win-btn" onClick={() => onWindowAction('minimize')} title="Minimize" aria-label="Minimize">
              <Icon name="minimize" />
            </button>
            <button className="win-btn" onClick={() => onWindowAction('maximize')} title="Maximize" aria-label="Maximize">
              <Icon name="maximize" />
            </button>
            <button
              className="win-btn win-close"
              onClick={() => onWindowAction('close')}
              title="Hide to tray"
              aria-label="Hide to tray"
            >
              <Icon name="close" />
            </button>
          </div>
        </div>
      </header>

      {/* The record, seen through the sleeve cutout */}
      <main className="preview-section">
        <div className="preview-stage-card">
          {media.thumbnailDataUrl && !usingDemo && (
            <div className="preview-album-blur" style={{ backgroundImage: `url(${media.thumbnailDataUrl})` }} />
          )}
          {(ambientLight.enabled || openPanel === 'ambient') && (
            <AmbientRimLight
              config={ambientLight}
              primaryColor={rimColors?.primary}
              secondaryColor={rimColors?.secondary}
              isPlaying={playerSynced || usingDemo}
              usingDemo={usingDemo}
              cornerRadius={12}
              className="is-preview-rim"
            />
          )}
          <div className="preview-stage-inner">
            <LyricStage
              styleId={currentStyle.id}
              lines={activeLines}
              clockSource={clockSource}
              fontScale={settings.fontScale}
              fontFamily={settings.fontFamily}
              palette={activePalette}
              trackTitle={trackTitle}
              trackArtist={trackArtist}
              trackArtwork={trackArtwork}
              trackDurationMs={trackDurationMs}
              themeEmoji={settings.themeEmoji}
            />
          </div>
        </div>
      </main>

      {/* The label's title: the style in use */}
      <section className="now-showing">
        <div className="style-heading">
          <h1 key={currentStyle.id} className="style-name">
            {currentStyle.name}
          </h1>
          <p className="style-desc">{currentStyle.description}</p>
        </div>

        <div className="transport">
          <button className="icon-btn" onClick={() => stepStyle(-1)} aria-label="Previous style" title="Previous style (Left arrow)">
            <Icon name="chevronLeft" size={18} />
          </button>
          <span className="counter tnum" aria-label={`Style ${currentIdx + 1} of ${STYLES.length}`}>
            <strong>{currentIdx + 1}</strong> of {STYLES.length}
          </span>
          <button className="icon-btn" onClick={() => stepStyle(1)} aria-label="Next style" title="Next style (Right arrow)">
            <Icon name="chevronRight" size={18} />
          </button>

          <span className="transport-gap" />

          {previousStyle && (
            <button
              className="nav-btn back-btn"
              onClick={() => handleSelectStyle(previousStyle.id)}
              title={`Go back to ${previousStyle.name}, the style you used before`}
              aria-label={`Back to ${previousStyle.name}`}
            >
              <Icon name="undo" />
              <span className="squeeze-label">Back to {previousStyle.name}</span>
            </button>
          )}
          <button
            className="nav-btn"
            aria-pressed={isPinned}
            onClick={() => handleTogglePin(currentStyle.id)}
            title={isPinned ? 'Remove from the tray menu' : 'Add to the tray menu for quick switching'}
            aria-label={isPinned ? 'In tray' : 'Pin to tray'}
          >
            <Icon name="pin" />
            <span className="squeeze-label">{isPinned ? 'In tray' : 'Pin to tray'}</span>
          </button>
        </div>
      </section>

      {/* Folded away: one clear bar brings every style back */}
      {stylesHidden && (
        <div className="credits-folded">
          <button
            ref={showStylesRef}
            className="btn-outline styles-toggle is-show"
            onClick={() => setStylesHidden(false)}
            aria-expanded="false"
            aria-controls="style-list"
          >
            <Icon name="chevronUp" />
            Show styles
            <span className="styles-toggle-count tnum">{STYLES.length}</span>
          </button>
        </div>
      )}

      {/* Every style, set like the credits on a record label. One click uses it. */}
      {!stylesHidden && (
        <nav id="style-list" className="credits" aria-label="All lyric styles">
          <div className="credits-head">
            <label className="find-field">
              <Icon name="search" size={15} />
              <input
                ref={findRef}
                type="text"
                value={query}
                placeholder="Find a style"
                aria-label="Find a style by name, kind or description"
                onChange={(e) => setQuery(e.target.value)}
                spellCheck={false}
              />
              {query && (
                <button className="find-clear" onClick={() => setQuery('')} aria-label="Clear the search">
                  <Icon name="close" size={14} />
                </button>
              )}
            </label>
            <span className="credits-head-end">
              <span className="find-count" aria-live="polite">
                {query ? (matching.length ? `${matching.length} of ${STYLES.length}` : 'No match') : `${STYLES.length} styles`}
              </span>
              <button
                ref={hideStylesRef}
                className="btn-outline styles-toggle"
                onClick={() => setStylesHidden(true)}
                aria-expanded="true"
                aria-controls="style-list"
                title="Fold the style list away to make the stage bigger"
              >
                <Icon name="chevronDown" />
                Hide styles
              </button>
            </span>
          </div>
          <div className="credits-grid">
          {STYLE_INDEX.map(({ family, styles }) => (
            <div key={family.id} className="credit-row">
              <span className="credit-family">{family.label}</span>
              <div className="credit-styles">
                {styles.map((s) => {
                  const inUse = shownStyleId === s.id;
                  const pinned = (settings.pinnedStyles || []).includes(s.id);
                  const dim = Boolean(query) && !styleMatches(s, query);
                  return (
                    <button
                      key={s.id}
                      className={`credit-link ${inUse ? 'is-in-use' : ''} ${dim ? 'is-dim' : ''}`}
                      aria-current={inUse ? 'true' : undefined}
                      aria-label={`${s.name}${pinned ? ', in tray' : ''}`}
                      onClick={() => handleSelectStyle(s.id)}
                      onMouseEnter={() => setHoverId(s.id)}
                      onMouseLeave={() => setHoverId((h) => (h === s.id ? null : h))}
                      onFocus={() => setHoverId(s.id)}
                      onBlur={() => setHoverId((h) => (h === s.id ? null : h))}
                    >
                      {inUse && <span className="on-deck" aria-hidden="true" />}
                      {s.name}
                      {pinned && <Icon name="pin" size={12} />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          </div>
          <div className="liner">
            <p className="liner-note">
              {linerStyle ? (
                <>
                  <strong>{linerStyle.name}</strong>
                  <span>{linerStyle.description}</span>
                </>
              ) : query && !matching.length ? (
                <span>Nothing matches “{query}”. Try a look, like comic, phone, film or space.</span>
              ) : (
                <span>Click a style to use it. It changes on the stage and on your lock screen.</span>
              )}
            </p>
            <span className="liner-keys" aria-hidden="true">
              <span><kbd>←</kbd><kbd>→</kbd> change style</span>
              <span><kbd>/</kbd> find</span>
            </span>
          </div>
        </nav>
      )}
    </div>
  );
}
