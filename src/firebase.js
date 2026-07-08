import { initializeApp } from "firebase/app";
import { getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyAlhWCOLthzCjtQR9knUvB5f0LNtIxJ83k",
  authDomain: "steel-odyssey-ffa2f.firebaseapp.com",
  projectId: "steel-odyssey-ffa2f",
  storageBucket: "steel-odyssey-ffa2f.firebasestorage.app",
  messagingSenderId: "431025651507",
  appId: "1:431025651507:web:48c40c4340c12ddd7a0846"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

/* ─── 저장소 어댑터: window.storage 인터페이스를 Firestore로 위임 ─── */
const COL = "sog-store"; // Firestore 컬렉션 이름

window.storage = {
  async get(key) {
    try {
      const snap = await getDoc(doc(db, COL, encodeKey(key)));
      if (!snap.exists()) throw new Error("not found");
      return { key, value: snap.data().value };
    } catch (e) {
      throw e;
    }
  },
  async set(key, value) {
    try {
      await setDoc(doc(db, COL, encodeKey(key)), { value });
      return { key, value };
    } catch (e) {
      console.error("storage.set error", e);
      return null;
    }
  },
  async delete(key) {
    try {
      await deleteDoc(doc(db, COL, encodeKey(key)));
      return { key, deleted: true };
    } catch (e) {
      return null;
    }
  },
  async list(prefix = "") {
    try {
      const snap = await getDocs(collection(db, COL));
      const keys = snap.docs
        .map(d => decodeKey(d.id))
        .filter(k => k.startsWith(prefix));
      return { keys };
    } catch (e) {
      return { keys: [] };
    }
  },
  // 지정 접두어로 시작하는 모든 키의 값을 한 번에 가져오기 (key -> value 맵)
  async getAll(prefix = "") {
    try {
      const snap = await getDocs(collection(db, COL));
      const out = {};
      snap.docs.forEach(d => {
        const k = decodeKey(d.id);
        if (k.startsWith(prefix)) out[k] = d.data().value;
      });
      return out;
    } catch (e) {
      console.error("storage.getAll error", e);
      return {};
    }
  }
};

// Firestore 문서 ID에 허용되지 않는 문자 인코딩
function encodeKey(k) { return encodeURIComponent(k).replace(/\./g, "%2E"); }
function decodeKey(k) { return decodeURIComponent(k); }
