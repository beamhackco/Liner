import React, { useEffect, useState } from 'react';
import LyricStage from '../styles/LyricStage';
import AmbientRimLight from './AmbientRimLight';

export default function OverlayWindow({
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
  onToggleAmbient,
}) {
  const { settings, media, ambientActive } = state;
  const ambientLight = settings.ambientLight || {};
  const isPlaying = media?.playbackStatus === 'Playing' || usingDemo;
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!ambientActive) return;
    const timer = setInterval(() => setNow(new Date()), 1000);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        onToggleAmbient(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearInterval(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [ambientActive, onToggleAmbient]);

  if (ambientActive) {
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const dateStr = now.toLocaleDateString([], {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });

    return (
      <div
        className="overlay-ambient"
        style={{
          backgroundColor: activePalette.ambientTint || '#06080f',
        }}
      >
        {media.thumbnailDataUrl && !usingDemo && (
          <div
            className="ambient-backdrop"
            style={{ backgroundImage: `url(${media.thumbnailDataUrl})` }}
          />
        )}
        <div className="ambient-scrim" />
        {ambientLight.enabled && ambientLight.showOnLockScreen !== false && (
          <AmbientRimLight
            config={ambientLight}
            primaryColor={rimColors?.primary}
            secondaryColor={rimColors?.secondary}
            isPlaying={isPlaying}
            usingDemo={usingDemo}
            cornerRadius={22}
            className="is-lockscreen-rim"
          />
        )}

        <div className="ambient-clock-block">
          <div className="ambient-date">{dateStr}</div>
          <div className="ambient-time">{timeStr}</div>
        </div>

        <div className="ambient-stage-wrap">
          <LyricStage
            styleId={settings.selectedStyle}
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
            emptyLabel="Waiting for synced lyrics"
          />
        </div>

        <div className="ambient-footer">
          <div className="ambient-track-pill">
            {media.thumbnailDataUrl && !usingDemo && (
              <img src={media.thumbnailDataUrl} alt="" className="ambient-art" />
            )}
            <span>
              {trackTitle} {trackArtist ? `• ${trackArtist}` : ''}
            </span>
          </div>
          <button className="ambient-exit-btn" onClick={() => onToggleAmbient(false)}>
            Press Esc or click to unlock
          </button>
        </div>
      </div>
    );
  }

  // Transparent click-through desktop overlay while unlocked
  return (
    <div className="overlay-unlocked">
      {ambientLight.enabled && ambientLight.showOnDesktop !== false && (
        <AmbientRimLight
          config={ambientLight}
          primaryColor={rimColors?.primary}
          secondaryColor={rimColors?.secondary}
          isPlaying={isPlaying}
          usingDemo={usingDemo}
          cornerRadius={18}
          className="is-desktop-rim"
        />
      )}
      {settings.showWhileUnlocked && (
        <div className="unlocked-card">
          <LyricStage
            styleId={settings.selectedStyle}
            lines={activeLines}
            clockSource={clockSource}
            fontScale={Math.max(65, (settings.fontScale || 100) * 0.85)}
            fontFamily={settings.fontFamily}
            palette={activePalette}
            trackTitle={trackTitle}
            trackArtist={trackArtist}
            trackArtwork={trackArtwork}
            trackDurationMs={trackDurationMs}
            themeEmoji={settings.themeEmoji}
            emptyLabel=""
          />
        </div>
      )}
    </div>
  );
}
