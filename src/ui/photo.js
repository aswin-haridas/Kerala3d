const CREDIT = '© OpenStreetMap contributors · Sentinel-2 cloudless by EOX';

/** Call straight after drawing the scene: the browser clears the canvas once the frame is shown. */
export function savePhoto(canvas, place) {
  const photo = document.createElement('canvas');
  photo.width = canvas.width;
  photo.height = canvas.height;
  const context = photo.getContext('2d');
  context.drawImage(canvas, 0, 0);
  const size = Math.round(photo.height / 40);
  context.fillStyle = '#fff';
  context.shadowColor = '#000';
  context.shadowBlur = size / 3;
  context.font = `700 ${size}px "Saira Condensed", sans-serif`;
  context.fillText(`Kerala 3D · ${place}`, size, photo.height - size);
  context.textAlign = 'right';
  context.font = `500 ${Math.round(size * 0.7)}px "Saira Condensed", sans-serif`;
  context.fillText(CREDIT, photo.width - size, photo.height - size);
  return new Promise((done) => photo.toBlob((blob) => {
    if (blob) {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `kerala3d-${new Date().toISOString().slice(0, 19).replace(/\D/g, '-')}.jpg`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }
    done(Boolean(blob));
  }, 'image/jpeg', 0.92));
}
