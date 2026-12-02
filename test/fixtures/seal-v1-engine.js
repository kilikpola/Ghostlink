// Seal v1 (ECDH P-256 output used as the AES-256-GCM key): the ECIES methods
// of CryptoEngine exactly as shipped in commit 182b485, the last commit before
// seal v2. test/seal-v2.test.mjs checks compatibility against this, not
// against git HEAD, which stops being v1 once v2 is committed.
  async encryptWithPublicKey(plaintext, pubKeyHex) {
    const keyBytes = new Uint8Array(pubKeyHex.match(/.{2}/g).map((byte) => parseInt(byte, 16)));
    const recipientPubKey = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      []
    );
    const ephemeral = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey"]);
    const sharedSecret = await crypto.subtle.deriveKey(
      {
        name: "ECDH",
        public: recipientPubKey
      },
      ephemeral.privateKey,
      {
        name: "AES-GCM",
        length: 256
      },
      true,
      ["encrypt", "decrypt"]
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const textBytes = new TextEncoder().encode(plaintext);
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      sharedSecret,
      textBytes
    );
    const ephemeralRaw = await crypto.subtle.exportKey("raw", ephemeral.publicKey);
    const ephemeralPubKeyHex = Array.from(new Uint8Array(ephemeralRaw)).map((b) => b.toString(16).padStart(2, "0")).join("");
    return {
      ephemeralPubKeyHex,
      ivHex: Array.from(iv).map((b) => b.toString(16).padStart(2, "0")).join(""),
      ciphertextHex: Array.from(new Uint8Array(ciphertext)).map((b) => b.toString(16).padStart(2, "0")).join("")
    };
  },
  async decryptWithPrivateKey(encBundle, privateKey) {
    const ephemeralRawBytes = new Uint8Array(encBundle.ephemeralPubKeyHex.match(/.{2}/g).map((byte) => parseInt(byte, 16)));
    const ephemeralPubKey = await crypto.subtle.importKey(
      "raw",
      ephemeralRawBytes,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      []
    );
    const sharedSecret = await crypto.subtle.deriveKey(
      {
        name: "ECDH",
        public: ephemeralPubKey
      },
      privateKey,
      {
        name: "AES-GCM",
        length: 256
      },
      true,
      ["encrypt", "decrypt"]
    );
    const iv = new Uint8Array(encBundle.ivHex.match(/.{2}/g).map((b) => parseInt(b, 16)));
    const ciphertext = new Uint8Array(encBundle.ciphertextHex.match(/.{2}/g).map((b) => parseInt(b, 16)));
    const decryptedBytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      sharedSecret,
      ciphertext
    );
    return new TextDecoder().decode(decryptedBytes);
  },
