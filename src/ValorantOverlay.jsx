import React, { useState, useEffect, useRef } from 'react';

// IndexedDB helpers
const DB_NAME = 'ValorantLineupDB';
const DB_VERSION = 1;
const LINEUPS_STORE = 'lineups';
const IMAGES_STORE = 'images';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LINEUPS_STORE)) {
        db.createObjectStore(LINEUPS_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(IMAGES_STORE)) {
        db.createObjectStore(IMAGES_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveLineup(db, lineup) {
  return new Promise((res, rej) => {
    const tx = db.transaction(LINEUPS_STORE, 'readwrite');
    const store = tx.objectStore(LINEUPS_STORE);
    const req = store.put(lineup);
    req.onsuccess = () => res();
    req.onerror = () => rej(req.error);
  });
}

async function saveImage(db, image) {
  // image = { id: string, blob: Blob }
  return new Promise((res, rej) => {
    const tx = db.transaction(IMAGES_STORE, 'readwrite');
    const store = tx.objectStore(IMAGES_STORE);
    const req = store.put(image);
    req.onsuccess = () => res();
    req.onerror = () => rej(req.error);
  });
}

async function getAllLineups(db) {
  return new Promise((res, rej) => {
    const tx = db.transaction(LINEUPS_STORE, 'readonly');
    const store = tx.objectStore(LINEUPS_STORE);
    const req = store.getAll();
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

async function getImagesByIds(db, ids) {
  return new Promise((res, rej) => {
    const tx = db.transaction(IMAGES_STORE, 'readonly');
    const store = tx.objectStore(IMAGES_STORE);
    const results = [];
    let count = 0;
    if (ids.length === 0) res([]);
    ids.forEach(id => {
      const req = store.get(id);
      req.onsuccess = () => {
        if (req.result) results.push(req.result);
        count++;
        if (count === ids.length) res(results);
      };
      req.onerror = () => rej(req.error);
    });
  });
}

// Utility: create a unique ID
function uuid() {
  return 'xxxxxx'.replace(/[x]/g, () =>
    ((Math.random() * 36) | 0).toString(36)
  );
}

export default function ValorantOverlay() {
  const [db, setDb] = useState(null);
  const [lineups, setLineups] = useState([]);
  const [selectedLineupId, setSelectedLineupId] = useState(null);
  const [selectedImages, setSelectedImages] = useState([]); // [{id,url}]
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [visible, setVisible] = useState(true);
  const [opacity, setOpacity] = useState(0.7);

  // Open DB and load lineups
  useEffect(() => {
    openDB()
      .then(database => {
        setDb(database);
        return getAllLineups(database);
      })
      .then(loadedLineups => {
        setLineups(loadedLineups);
        if (loadedLineups.length > 0) setSelectedLineupId(loadedLineups[0].id);
      })
      .catch(console.error);
  }, []);

  // Load images when lineup changes
  useEffect(() => {
    if (!db || !selectedLineupId) {
      setSelectedImages([]);
      return;
    }
    const lineup = lineups.find(l => l.id === selectedLineupId);
    if (!lineup) {
      setSelectedImages([]);
      return;
    }
    getImagesByIds(db, lineup.imageIds)
      .then(imgs => {
        const urls = imgs.map(img => ({
          id: img.id,
          url: URL.createObjectURL(img.blob),
        }));
        setSelectedImages(urls);
        setCurrentImageIndex(0);
      })
      .catch(console.error);
  }, [db, selectedLineupId, lineups]);

  // Keyboard controls: toggle visibility & cycle images
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'F8') setVisible(v => !v);
      if (!visible) return;
      if (e.key === 'ArrowRight') setCurrentImageIndex(i => (i + 1) % selectedImages.length);
      if (e.key === 'ArrowLeft') setCurrentImageIndex(i => (i - 1 + selectedImages.length) % selectedImages.length);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, selectedImages.length]);

  // Upload images, create new lineup
  async function createLineup(e) {
    if (!db) return;
    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    const id = uuid();
    const imageIds = [];

    for (const f of files) {
      const imgId = uuid();
      imageIds.push(imgId);
      await saveImage(db, { id: imgId, blob: f });
    }

    const newLineup = {
      id,
      name: `Lineup ${lineups.length + 1}`,
      imageIds,
      createdAt: new Date().toISOString(),
    };
    await saveLineup(db, newLineup);

    const updatedLineups = [...lineups, newLineup];
    setLineups(updatedLineups);
    setSelectedLineupId(id);

    e.target.value = null;
  }

  // Delete lineup and its images
  async function deleteLineup(id) {
    if (!db) return;
    const lineup = lineups.find(l => l.id === id);
    if (!lineup) return;

    // Delete images
    const txImg = db.transaction(IMAGES_STORE, 'readwrite');
    const imgStore = txImg.objectStore(IMAGES_STORE);
    lineup.imageIds.forEach(imgId => imgStore.delete(imgId));
    await txImg.complete;

    // Delete lineup
    const txLineup = db.transaction(LINEUPS_STORE, 'readwrite');
    const lineupStore = txLineup.objectStore(LINEUPS_STORE);
    lineupStore.delete(id);
    await txLineup.complete;

    const updatedLineups = lineups.filter(l => l.id !== id);
    setLineups(updatedLineups);

    if (selectedLineupId === id) setSelectedLineupId(updatedLineups.length ? updatedLineups[0].id : null);
  }

  return (
    <>
      {/* Control Panel */}
      <div style={{
        position: 'fixed', bottom: 20, left: 20, width: 360,
        backgroundColor: 'rgba(0,0,0,0.85)', color: 'white',
        padding: 20, borderRadius: 14, fontFamily: 'Segoe UI, Tahoma, Geneva, Verdana, sans-serif',
        zIndex: 99999,
        userSelect: 'none',
      }}>
        <h1 style={{ margin: '0 0 12px', fontWeight: '700', fontSize: 20, color: '#ff4655' }}>
          Valorant Lineup Overlay
        </h1>

        <label
          htmlFor="upload-lineup"
          style={{
            display: 'block',
            marginBottom: 15,
            backgroundColor: '#ff4655',
            color: 'white',
            padding: '10px 16px',
            borderRadius: 10,
            textAlign: 'center',
            cursor: 'pointer',
            fontWeight: '600',
            userSelect: 'none',
          }}
        >
          + Upload New Lineup Images
          <input
            id="upload-lineup"
            type="file"
            accept="image/*"
            multiple
            onChange={createLineup}
            style={{ display: 'none' }}
          />
        </label>

        <div style={{ marginBottom: 16 }}>
          <strong style={{ display: 'block', marginBottom: 6 }}>Saved Lineups</strong>
          {lineups.length === 0 && <em>No lineups yet. Upload images to add.</em>}
          {lineups.map(l => (
            <div
              key={l.id}
              onClick={() => setSelectedLineupId(l.id)}
              title={`Created: ${new Date(l.createdAt).toLocaleString()}`}
              style={{
                backgroundColor: l.id === selectedLineupId ? '#ff4655' : '#222',
                padding: '8px 12px',
                borderRadius: 8,
                marginBottom: 8,
                cursor: 'pointer',
                userSelect: 'none',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontWeight: '600',
                fontSize: 14,
                transition: 'background-color 0.2s ease',
              }}
            >
              <span>{l.name} ({l.imageIds.length} image{l.imageIds.length !== 1 ? 's' : ''})</span>
              <button
                onClick={ev => {
                  ev.stopPropagation();
                  if (window.confirm(`Delete lineup "${l.name}"?`)) deleteLineup(l.id);
                }}
                style={{
                  backgroundColor: 'transparent',
                  border: 'none',
                  color: 'white',
                  cursor: 'pointer',
                  fontWeight: 'bold',
                  fontSize: 18,
                  lineHeight: 1,
                  padding: '0 6px',
                  userSelect: 'none',
                }}
                aria-label={`Delete lineup ${l.name}`}
                title="Delete lineup"
              >
                ×
              </button>
            </div>
          ))}
        </div>

        <div style={{ marginBottom: 10 }}>
          <label style={{ display: 'block', marginBottom: 6 }}>
            Overlay Opacity: <strong>{Math.round(opacity * 100)}%</strong>
          </label>
          <input
            type="range"
            min="0.1"
            max="1"
            step="0.01"
            value={opacity}
            onChange={e => setOpacity(parseFloat(e.target.value))}
            style={{ width: '100%' }}
            aria-label="Overlay opacity slider"
          />
        </div>

        <div style={{
          fontSize: 12,
          color: '#bbb',
          userSelect: 'none',
          lineHeight: 1.4,
          marginTop: 8,
        }}>
          <p><b>Controls:</b></p>
          <ul style={{ paddingLeft: 18, margin: '4px 0' }}>
            <li><kbd style={kbdStyle}>F8</kbd> Toggle overlay visibility</li>
            <li><kbd style={kbdStyle}>←</kbd> / <kbd style={kbdStyle}>→</kbd> Cycle lineup images</li>
          </ul>
          <p>Overlay is fully click-through; just play as normal.</p>
        </div>
      </div>

      {/* Fullscreen Overlay Image */}
      {visible && selectedImages.length > 0 && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            width: '100vw',
            height: '100vh',
            zIndex: 99998,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            pointerEvents: 'none',
            backgroundColor: 'transparent',
            userSelect: 'none',
            userDrag: 'none',
          }}
          aria-live="polite"
          aria-label="Valorant lineup overlay"
        >
          <img
            draggable={false}
            src={selectedImages[currentImageIndex].url}
            alt={`Lineup image ${currentImageIndex + 1} of ${selectedImages.length}`}
            style={{
              maxWidth: '100%',
              maxHeight: '100%',
              objectFit: 'contain',
              opacity,
              pointerEvents: 'none',
              userSelect: 'none',
              userDrag: 'none',
              filter: 'drop-shadow(0 0 4px rgba(255,70,85,0.8))',
              transition: 'opacity 0.3s ease',
            }}
          />
        </div>
      )}

      {/* Visibility Indicator */}
      <div
        style={{
          position: 'fixed',
          top: 20,
          right: 20,
          backgroundColor: 'rgba(0,0,0,0.65)',
          color: 'white',
          padding: '8px 14px',
          borderRadius: 12,
          fontSize: 14,
          zIndex: 99999,
          userSelect: 'none',
          fontWeight: '600',
          fontFamily: 'Segoe UI, Tahoma, Geneva, Verdana, sans-serif',
          boxShadow: '0 0 8px rgba(255,70,85,0.7)',
        }}
      >
        Overlay: <strong>{visible ? 'ON' : 'OFF'}</strong> <small style={{ opacity: 0.7 }}>(Toggle with <kbd style={kbdStyle}>F8</kbd>)</small>
      </div>
    </>
  );
}

const kbdStyle = {
  display: 'inline-block',
  padding: '2px 6px',
  fontSize: '12px',
  fontWeight: '700',
  lineHeight: '1',
  color: '#fff',
  backgroundColor: '#ff4655',
  borderRadius: '6px',
  userSelect: 'none',
  margin: '0 4px',
  fontFamily: 'Segoe UI, Tahoma, Geneva, Verdana, sans-serif',
};
