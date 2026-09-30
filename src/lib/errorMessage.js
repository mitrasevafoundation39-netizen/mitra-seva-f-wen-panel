// सभी errors को user-friendly हिंदी message में बदलना।
// Server/API error, network error और user-input error अलग-अलग पहचाने जाते हैं।

export function getErrorMessage(error, fallback = 'कुछ गलत हो गया। कृपया पुनः प्रयास करें।') {
  if (!error) return fallback;
  const code = error.code || error.status || '';
  const msg = String(error.message || error.error || '');

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'इंटरनेट कनेक्शन नहीं है। कनेक्शन जाँच कर पुनः प्रयास करें।';
  }
  if (code === 'unavailable' || code === 'deadline-exceeded' || /network|fetch failed|timeout/i.test(msg)) {
    return 'सर्वर से जुड़ने में समय लग रहा है (नेटवर्क धीमा है)। कृपया पुनः प्रयास करें।';
  }
  if (code === 'permission-denied' || code === 401 || code === 403) {
    return 'इस जानकारी को देखने/बदलने की अनुमति नहीं है।';
  }
  if (code === 'failed-precondition' && /index/i.test(msg)) {
    return 'डेटाबेस index तैयार नहीं है — व्यवस्थापक से संपर्क करें (Firestore index)।';
  }
  if (code === 'not-found' || code === 404) {
    return 'रिकॉर्ड नहीं मिला। हो सकता है वह हटा दिया गया हो।';
  }
  if (code === 'invalid-argument' || code === 400) {
    return msg || 'दर्ज की गई जानकारी सही नहीं है। कृपया जाँचें।';
  }
  if (code === 409) {
    return msg || 'यह रिकॉर्ड पहले से मौजूद है (duplicate)।';
  }
  if (typeof code === 'number' && code >= 500) {
    return 'सर्वर में त्रुटि आई। कुछ देर बाद पुनः प्रयास करें।';
  }
  return fallback;
}

// Promise पर timeout — धीमे नेटवर्क पर UI hang न हो
export function withTimeout(promise, ms = 20000) {
  let t;
  const timeout = new Promise((_, reject) => {
    t = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'deadline-exceeded' })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}
