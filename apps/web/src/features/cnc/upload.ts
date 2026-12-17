/** Upload with progress (fetch can't report upload progress, XHR can). */
export interface UploadResult {
  id: string;
}

export function uploadStep(
  file: File,
  material: string,
  name: string,
  onProgress: (fraction: number) => void,
): { promise: Promise<UploadResult>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<UploadResult>((resolve, reject) => {
    xhr.open("POST", "/api/cnc/upload");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onerror = () => reject(new Error("Couldn't reach the server. Check your connection and try again."));
    xhr.onabort = () => reject(new Error("Upload cancelled."));
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      const obj = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
      if (xhr.status >= 200 && xhr.status < 300 && typeof obj.id === "string") {
        resolve({ id: obj.id });
        return;
      }
      const message = typeof obj.error === "string" ? obj.error : `The upload failed (error ${xhr.status}).`;
      reject(new Error(message));
    };
    const form = new FormData();
    form.append("file", file);
    form.append("material", material);
    if (name.trim()) form.append("name", name.trim());
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}
