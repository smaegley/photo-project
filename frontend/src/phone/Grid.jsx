import { memo, useEffect, useMemo, useRef, useState } from "react";
import { groupByHeading } from "./headings";

const COLUMNS = 3; // also in phone.css
const GAP = 2;
const BLOCK = 60;  // photos; whole rows

// Windowing: a phone can't scroll thousands of live tiles smoothly, so each heading's
// photos are cut into blocks and only the blocks near the screen have tiles in them.
// (Whole headings would be too coarse: a decade of scans is hundreds of photos.)
export function splitBlocks({ photos, start }) {
  const blocks = [];
  for (let i = 0; i < photos.length; i += BLOCK) {
    blocks.push({ photos: photos.slice(i, i + BLOCK), start: start + i });
  }
  return blocks;
}

// Centre photo `index` on the screen unless part of it already shows below `topEdge`
// (the bottom of the top bar). Works from its block, as the tile itself may not exist.
export function revealTile(index, topEdge) {
  const block = [...document.querySelectorAll("[data-start]")]
    .findLast((el) => Number(el.dataset.start) <= index);
  if (!block) return;
  const { top, height } = block.getBoundingClientRect();
  const rowHeight = (height + GAP) / Number(block.dataset.rows);
  const rowTop = top + rowHeight * Math.floor((index - Number(block.dataset.start)) / COLUMNS);
  if (rowTop + rowHeight - GAP > topEdge && rowTop < window.innerHeight) return;
  window.scrollBy({ top: rowTop + rowHeight / 2 - window.innerHeight / 2, behavior: "instant" });
}

export default function Grid({ photos, total, loading, error, stale, onOpen, onLoadMore, onClearFilters }) {
  const sentinelRef = useRef(null);
  const groups = useMemo(() => groupByHeading(photos), [photos]);

  // With nothing loaded the cause may be an expired login, which only a page load renews.
  const retry = photos.length ? onLoadMore : () => window.location.reload();

  // Observe afresh after every page: an observer only reports changes, so a sentinel
  // still in range after a short page would never fire again. After an error, only
  // the button retries.
  useEffect(() => {
    if (!photos.length || error) return;
    const io = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && onLoadMore(),
      { rootMargin: "800px" }
    );
    io.observe(sentinelRef.current);
    return () => io.disconnect();
  }, [photos, error, onLoadMore]);

  if (!photos.length && !loading && !error) {
    return (
      <div className="phone-message">
        <p>No photos match.</p>
        <button className="phone-button" onClick={onClearFilters}>Clear filters</button>
      </div>
    );
  }

  return (
    <div className={`phone-grid ${stale ? "stale" : ""}`} aria-busy={loading}>
      {!photos.length && loading && <LoadingTiles />}
      {/* A heading can recur, so groups are keyed by position. */}
      {groups.map((g) => (
        <section key={g.start}>
          <h2>{g.heading}</h2>
          {splitBlocks(g).map((b) => (
            <Block key={b.start} {...b} heading={g.heading} onOpen={onOpen} />
          ))}
        </section>
      ))}
      {error && (
        <div className="phone-message">
          <p>{photos.length ? "Couldn’t load more photos." : "Couldn’t load the photos."}</p>
          <button className="phone-button" onClick={retry}>Try again</button>
        </div>
      )}
      <div ref={sentinelRef} className="phone-sentinel">
        {loading && photos.length > 0 && photos.length < total && "Loading more…"}
      </div>
    </div>
  );
}

function Block({ photos, start, heading, onOpen }) {
  const ref = useRef(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => setNear(entries[entries.length - 1].isIntersecting),
      { rootMargin: "1200px 0px" }
    );
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);

  // Empty, the block is held at exactly the same height by CSS, from --rows.
  const rows = Math.ceil(photos.length / COLUMNS);
  return (
    <div ref={ref} className={`phone-tiles ${near ? "" : "empty"}`} style={{ "--rows": rows }}
         data-start={start} data-rows={rows}>
      {near && photos.map((p, i) => (
        <Tile key={p.id} photo={p} index={start + i} heading={heading} onOpen={onOpen} />
      ))}
    </div>
  );
}

// Memoized: a new page must not re-render the tiles already there.
const Tile = memo(function Tile({ photo, index, heading, onOpen }) {
  const [failed, setFailed] = useState(false);
  // The button's own background is the placeholder, for loading and failed alike.
  return (
    <button className="phone-tile" onClick={() => onOpen(index)}
            aria-label={photo.caption || `Photo, ${heading}`}>
      {!failed && (
        <img src={photo.thumb_url} alt="" loading="lazy" decoding="async"
             onError={() => setFailed(true)} />
      )}
    </button>
  );
});

function LoadingTiles() {
  return (
    <section aria-hidden="true">
      <h2>{"\u00a0"}</h2>
      <div className="phone-tiles">
        {Array.from({ length: 18 }, (_, i) => <div key={i} className="phone-tile" />)}
      </div>
    </section>
  );
}
