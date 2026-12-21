// バイト列を base64url (パディングなし) にする
// どの層からも使うので、何にも依存させない

export const bytesToBase64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
