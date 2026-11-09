import type { Todo } from '@eddo/core-client';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { TodoYoutubeVideo, youtubeVideoId } from './todo_youtube_video';

const todo = {
  _id: '2026-11-08T12:00:00.000Z',
  title: 'Example video',
  metadata: { 'youtube:videoId': 'abcdefghijk' },
};
afterEach(cleanup);

describe('YouTube metadata recognition', () => {
  const invalidMetadata: Array<Todo['metadata']> = [
    undefined,
    {},
    { 'youtube:videoId': ['abcdefghijk'] },
    { 'youtube:videoId': 'short' },
    { 'youtube:videoId': 'https://attacker.test' },
    { 'youtube:videoId': 'abcdefghij/' },
  ];
  it.each(invalidMetadata)('rejects missing or invalid IDs %j', (metadata) => {
    expect(youtubeVideoId(metadata)).toBeUndefined();
  });
  it('accepts canonical IDs containing letters, digits, underscore, and hyphen', () => {
    expect(youtubeVideoId({ 'youtube:videoId': 'Ab9_-cdefgh' })).toBe('Ab9_-cdefgh');
  });
});

describe('flyout YouTube player', () => {
  it('automatically loads the player without a separate thumbnail or consent button', () => {
    const { container } = render(<TodoYoutubeVideo todo={todo} />);
    expect(screen.queryByRole('button', { name: 'Load video' })).toBeNull();
    expect(container.querySelector('iframe')?.getAttribute('loading')).toBe('eager');
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open on YouTube' }).getAttribute('href')).toBe(
      'https://www.youtube.com/watch?v=abcdefghijk',
    );
  });

  it('loads only a fixed privacy-enhanced embed, without autoplay', () => {
    render(<TodoYoutubeVideo todo={todo} />);
    const frame = screen.getByTitle('Example video — YouTube video');
    expect(frame.getAttribute('src')).toBe(
      'https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=0&rel=0',
    );
    expect(frame.getAttribute('sandbox')).toBe(
      'allow-scripts allow-same-origin allow-presentation',
    );
    expect(frame.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    expect(frame.getAttribute('allow')).not.toContain('autoplay');
    expect(screen.getByRole('link', { name: 'Open on YouTube' })).toBeTruthy();
  });

  it('unloads playback and requires another explicit load', () => {
    const { container } = render(<TodoYoutubeVideo todo={todo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unload player' }));
    expect(container.querySelector('iframe')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Load video' }));
    expect(container.querySelector('iframe')).not.toBeNull();
  });

  it('resets when navigating to a different todo or video', () => {
    const { container, rerender } = render(<TodoYoutubeVideo todo={todo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unload player' }));
    rerender(<TodoYoutubeVideo todo={{ ...todo, _id: 'different-todo' }} />);
    expect(container.querySelector('iframe')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Unload player' }));
    rerender(
      <TodoYoutubeVideo
        todo={{ ...todo, _id: 'different-todo', metadata: { 'youtube:videoId': 'lmnopqrstuv' } }}
      />,
    );
    expect(container.querySelector('iframe')?.getAttribute('src')).toContain(
      '/embed/lmnopqrstuv?autoplay=0',
    );
  });

  it('renders nothing for ordinary todos or invalid metadata', () => {
    const { container, rerender } = render(
      <TodoYoutubeVideo todo={{ ...todo, metadata: undefined }} />,
    );
    expect(container.textContent).toBe('');
    rerender(<TodoYoutubeVideo todo={{ ...todo, metadata: { 'youtube:videoId': 'invalid' } }} />);
    expect(container.textContent).toBe('');
  });
});
