// Phones can open their native camera directly. Use a preview for laptop webcams.
export function connectPhotoCamera({ button, input, onPhoto, onOpen }) {
  const dialog = document.getElementById('camera-dialog');
  const video = document.getElementById('live-camera');
  const snap = document.getElementById('capture-frame');
  const cancel = document.getElementById('cancel-camera');
  const status = document.getElementById('camera-instructions');
  const message = document.getElementById('camera-message');
  let session;

  function close() {
    session = undefined;
    video.srcObject?.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    snap.disabled = true;
    if (dialog.open) dialog.close();
  }

  button.addEventListener('click', async () => {
    message.hidden = true;
    message.textContent = '';
    if ((navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches)
      || !navigator.mediaDevices?.getUserMedia || !dialog.showModal) {
      input.click();
      return;
    }
    onOpen();
    const request = {};
    session = request;
    status.textContent = 'Allow camera access to photograph the page.';
    dialog.showModal();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: {ideal:'environment'}, width: {ideal:1920}, height: {ideal:1440} },
      });
      // The browser's permission prompt may resolve after the user cancels.
      if (request !== session) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      stream.getVideoTracks()[0].addEventListener('ended', () => {
        if (session === request) {
          close();
          message.hidden = false;
          message.textContent = 'The camera disconnected. Try again or choose an image.';
        }
      });
      await video.play();
      if (request !== session) return;
      status.textContent = 'Fit the whole page in the frame. Hold it steady and upright.';
      snap.disabled = false;
      snap.focus();
    } catch (error) {
      if (request !== session) return;
      close();
      message.hidden = false;
      message.textContent = error.name === 'NotAllowedError'
        ? 'Camera access is off. Allow it in browser settings or choose an image.'
        : 'Camera unavailable. Check that it is connected or choose an image.';
    }
  });

  snap.addEventListener('click', () => {
    if (!session || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video,0,0);
    // Stop the stream before OCR starts.
    close();
    canvas.toBlob(blob => {
      if (blob) onPhoto(blob);
      else {
        message.hidden = false;
        message.textContent = 'Capture failed. Try taking another photo.';
      }
    }, 'image/jpeg', 0.95);
  });
  cancel.addEventListener('click',close);
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();
    close();
  });
  window.addEventListener('pagehide', close);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && session) close();
  });
  return close;
}
