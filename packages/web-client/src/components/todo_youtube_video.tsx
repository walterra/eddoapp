import type { Todo } from '@eddo/core-client';
import { useState, type ReactElement } from 'react';

import { BTN_GHOST, BTN_PRIMARY, TEXT_LINK } from '../styles/interactive';

type YoutubeVideoTodo = Pick<Todo, '_id' | 'title' | 'metadata'>;
export interface TodoYoutubeVideoProps {
  todo: YoutubeVideoTodo;
}
interface YoutubePlayerProps {
  videoId: string;
  title: string;
}

/** Accepts only a single canonical video ID, never an arbitrary embed URL. */
export function youtubeVideoId(metadata: Todo['metadata']): string | undefined {
  const value = metadata?.['youtube:videoId'];
  return typeof value === 'string' && /^[A-Za-z0-9_-]{11}$/.test(value) ? value : undefined;
}

/** Restricts playback to the privacy-enhanced embed origin without automatic playback. */
function YoutubeEmbed({ videoId, title }: YoutubePlayerProps): ReactElement {
  return (
    <iframe
      allow="encrypted-media; picture-in-picture; fullscreen"
      allowFullScreen
      className="h-full w-full border-0"
      loading="eager"
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation"
      src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=0&rel=0`}
      title={`${title} — YouTube video`}
    />
  );
}

/** Loads the player when the flyout opens without starting playback. */
function YoutubePlayer({ videoId, title }: YoutubePlayerProps): ReactElement {
  const [loaded, setLoaded] = useState(true);
  return (
    <section aria-label="YouTube video" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-medium tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
          Video
        </h3>
        <a
          className={`${TEXT_LINK} text-sm`}
          href={`https://www.youtube.com/watch?v=${videoId}`}
          rel="noopener noreferrer"
          target="_blank"
        >
          Open on YouTube
        </a>
      </div>
      <div className="aspect-video overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-900">
        {loaded ? (
          <YoutubeEmbed title={title} videoId={videoId} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center">
            <button className={BTN_PRIMARY} onClick={() => setLoaded(true)} type="button">
              Load video
            </button>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Loading the player connects to YouTube. Playback does not start automatically.
            </p>
          </div>
        )}
      </div>
      {loaded && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Unavailable here? Use Open on YouTube.
          </p>
          <button className={BTN_GHOST} onClick={() => setLoaded(false)} type="button">
            Unload player
          </button>
        </div>
      )}
    </section>
  );
}

/** Recognizes imported YouTube metadata and resets the player when the selected todo changes. */
export function TodoYoutubeVideo({ todo }: TodoYoutubeVideoProps): ReactElement | null {
  const videoId = youtubeVideoId(todo.metadata);
  if (!videoId) return null;
  return <YoutubePlayer key={`${todo._id}:${videoId}`} title={todo.title} videoId={videoId} />;
}
