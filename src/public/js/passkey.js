function base64urlToBuffer(value) {
  const pad = (4 - (value.length % 4)) % 4;
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bufferToBase64url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function showError(message) {
  const el = document.getElementById('passkey-error');
  if (!el) return;
  el.hidden = false;
  el.textContent = message;
}

function registrationToJSON(credential) {
  return {
    id: credential.id,
    rawId: bufferToBase64url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment || undefined,
    clientExtensionResults: credential.getClientExtensionResults?.() || {},
    response: {
      clientDataJSON: bufferToBase64url(credential.response.clientDataJSON),
      attestationObject: bufferToBase64url(credential.response.attestationObject),
      transports: credential.response.getTransports?.() || [],
    },
  };
}

function authenticationToJSON(credential) {
  const response = {
    clientDataJSON: bufferToBase64url(credential.response.clientDataJSON),
    authenticatorData: bufferToBase64url(credential.response.authenticatorData),
    signature: bufferToBase64url(credential.response.signature),
  };
  if (credential.response.userHandle) {
    response.userHandle = bufferToBase64url(credential.response.userHandle);
  }
  return {
    id: credential.id,
    rawId: bufferToBase64url(credential.rawId),
    type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment || undefined,
    clientExtensionResults: credential.getClientExtensionResults?.() || {},
    response,
  };
}

function registrationSelection(selection) {
  if (!selection) return undefined;
  // Drop the legacy requireResidentKey flag. residentKey already says preferred.
  const next = {};
  if (selection.residentKey) next.residentKey = selection.residentKey;
  if (selection.userVerification) next.userVerification = selection.userVerification;
  return next;
}

function toPublicKey(kind, options) {
  // Copy only the fields the phone accepts. The page JSON also carries
  // hints and credProps; Windows fails the QR flow after the phone connects
  // when those are forwarded.
  if (kind === 'registration') {
    return {
      rp: options.rp,
      user: {
        name: options.user.name,
        displayName: options.user.displayName,
        id: base64urlToBuffer(options.user.id),
      },
      challenge: base64urlToBuffer(options.challenge),
      pubKeyCredParams: options.pubKeyCredParams,
      timeout: options.timeout,
      attestation: options.attestation,
      authenticatorSelection: registrationSelection(options.authenticatorSelection),
      excludeCredentials: (options.excludeCredentials || []).map((cred) =>
        credentialDescriptor(cred),
      ),
    };
  }
  return {
    challenge: base64urlToBuffer(options.challenge),
    timeout: options.timeout,
    rpId: options.rpId,
    userVerification: options.userVerification,
    allowCredentials: (options.allowCredentials || []).map((cred) =>
      credentialDescriptor(cred),
    ),
  };
}

function credentialDescriptor(cred) {
  const descriptor = {
    type: cred.type,
    id: base64urlToBuffer(cred.id),
  };
  if (Array.isArray(cred.transports) && cred.transports.length > 0) {
    descriptor.transports = cred.transports;
  }
  return descriptor;
}

const form = document.getElementById('passkey-form');
const optionsEl = document.getElementById('passkey-options');

if (form && optionsEl) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    if (!window.PublicKeyCredential) {
      showError("Ce navigateur ne prend pas en charge les clés d'accès.");
      return;
    }
    const tokenInput = document.getElementById('token');
    if (tokenInput && !tokenInput.value.trim()) {
      showError('Jeton de configuration invalide.');
      tokenInput.focus();
      return;
    }
    if (button) button.disabled = true;
    const kind = form.dataset.kind;
    try {
      const options = JSON.parse(optionsEl.textContent);
      const publicKey = toPublicKey(kind, options);
      const credential =
        kind === 'registration'
          ? await navigator.credentials.create({ publicKey })
          : await navigator.credentials.get({ publicKey });
      if (!credential) {
        showError("Clé d'accès refusée. Veuillez réessayer.");
        if (button) button.disabled = false;
        return;
      }
      document.getElementById('credential').value = JSON.stringify(
        kind === 'registration'
          ? registrationToJSON(credential)
          : authenticationToJSON(credential),
      );
      form.submit();
    } catch (err) {
      if (button) button.disabled = false;
      if (err && err.name === 'NotAllowedError') {
        showError(
          kind === 'registration'
            ? "L'application Psono sur iPhone ne peut pas créer cette clé. Utilisez l'extension Psono dans ce navigateur, connectée, avec le type Passkey activé."
            : 'Opération annulée. Veuillez réessayer.',
        );
        return;
      }
      showError("Impossible d'utiliser la clé d'accès. Veuillez réessayer.");
    }
  });
}
