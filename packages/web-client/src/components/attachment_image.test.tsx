/**
 * Tests for the AttachmentImage component backed by the attachments API.
 */
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchAttachmentFile } from '../api/attachments_api';
import { AttachmentImage } from './attachment_image';

vi.mock('../api/attachments_api', () => ({
  fetchAttachmentFile: vi.fn(),
}));

const mockedFetchFile = vi.mocked(fetchAttachmentFile);

describe('AttachmentImage', () => {
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    createObjectURL = vi.fn(() => 'blob:mock-url');
    revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders nothing without a docId', () => {
    const { container } = render(<AttachmentImage docId="" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('loads the blob and renders an image with an object URL', async () => {
    mockedFetchFile.mockResolvedValue(new Blob(['data'], { type: 'image/png' }));

    render(<AttachmentImage alt="Attachment one" docId="todo-1/desc/a.png" />);

    await waitFor(() => {
      expect(screen.getByAltText('Attachment one')).toHaveAttribute('src', 'blob:mock-url');
    });
    expect(mockedFetchFile).toHaveBeenCalledWith('todo-1/desc/a.png');
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it('shows an error state when the download fails', async () => {
    mockedFetchFile.mockRejectedValue(new Error('not found'));

    render(<AttachmentImage docId="todo-1/desc/missing.png" />);

    await waitFor(() => {
      expect(screen.getByText('not found')).toBeInTheDocument();
    });
  });

  it('revokes the object URL on unmount', async () => {
    mockedFetchFile.mockResolvedValue(new Blob(['data'], { type: 'image/png' }));

    const { unmount } = render(<AttachmentImage docId="todo-1/desc/a.png" />);
    await waitFor(() => {
      expect(screen.getByAltText('Attachment')).toBeInTheDocument();
    });

    unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });
});
