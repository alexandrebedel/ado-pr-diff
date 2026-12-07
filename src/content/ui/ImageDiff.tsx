import { useEffect, useRef, useState } from 'preact/hooks';
import type { AdoClient } from '../ado/api';
import { imageSides, type ImageSide } from '../model/images';
import type { FileChange } from '../model/types';
import { formatBytes } from '../util';

type Status = { kind: 'loading' } | { kind: 'loaded'; width: number; height: number } | { kind: 'error' };

function ImagePane({ src, side, name, size }: { src: string; side: ImageSide; name: string; size: number | undefined }) {
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const dimensions = status.kind === 'loaded' ? `${status.width} × ${status.height}` : '';

  return (
    <figure class={`image-pane ${side.tone}`}>
      <figcaption>{side.label}</figcaption>
      <div class="image-frame">
        {status.kind === 'loading' && (
          <span class="image-loading">
            <span class="spinner" aria-hidden="true" />
            Loading image…
          </span>
        )}
        {status.kind === 'error' ? (
          <span class="image-error">
            This image could not be displayed.{' '}
            <button class="link" onClick={() => setStatus({ kind: 'loading' })}>
              Retry
            </button>
          </span>
        ) : (
          <img
            src={src}
            alt={`${name}, ${side.label.toLowerCase()}`}
            hidden={status.kind === 'loading'}
            onLoad={(event) => setStatus({ kind: 'loaded', width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
            onError={() => setStatus({ kind: 'error' })}
          />
        )}
      </div>
      {status.kind === 'loaded' && <span class="image-meta">{size === undefined ? dimensions : `${dimensions} · ${formatBytes(size)}`}</span>}
    </figure>
  );
}

interface ImageDiffProps {
  client: AdoClient;
  file: FileChange;
  reached: boolean;
  shown: boolean;
  onShow(): void;
}

export function ImageDiff({ client, file, reached, shown, onShow }: ImageDiffProps) {
  const asked = useRef(false);
  const [sizes, setSizes] = useState<ReadonlyMap<string, number>>(new Map());
  const box = useRef<HTMLDivElement>(null);
  const sides = imageSides(file);
  const ids = sides.map((side) => side.objectId).join(',');
  const name = file.path.slice(file.path.lastIndexOf('/') + 1);

  useEffect(() => {
    if (!reached || !ids) return;
    let alive = true;
    for (const id of ids.split(',')) {
      void client.imageSize(id).then((size) => {
        if (alive && size !== null) setSizes((current) => new Map(current).set(id, size));
      });
    }
    return () => {
      alive = false;
    };
  }, [client, reached, ids]);

  useEffect(() => {
    if (shown && asked.current) box.current?.focus({ preventScroll: true });
  }, [shown]);

  if (!shown) {
    const known = sides.flatMap((side) => {
      const size = sizes.get(side.objectId);
      return size === undefined ? [] : [formatBytes(size)];
    });
    const weight = known.length > 0 && known.length === sides.length ? ` (${known.join(' → ')})` : '';
    return (
      <div class="note">
        Image not shown{weight}.{' '}
        <button
          class="link"
          onClick={() => {
            asked.current = true;
            onShow();
          }}
        >
          Show image
        </button>
      </div>
    );
  }
  return (
    <div class="image-diff" ref={box} tabIndex={-1}>
      {sides.map((side) => (
        <ImagePane key={`${side.key}:${side.objectId}`} src={client.imageUrl(side.objectId)} side={side} name={name} size={sizes.get(side.objectId)} />
      ))}
    </div>
  );
}
