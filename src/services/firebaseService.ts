import { 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  getDocs, 
  addDoc, 
  query, 
  orderBy, 
  serverTimestamp, 
  Timestamp 
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const createOrUpdateUser = async (user: any) => {
  const userPath = `users/${user.uid}`;
  try {
    const userRef = doc(db, userPath);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
};

export const createChatSession = async (userId: string, title: string) => {
  const sessionPath = `users/${userId}/sessions`;
  try {
    const sessionRef = await addDoc(collection(db, sessionPath), {
      userId,
      title,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastMessage: '',
    });
    return sessionRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, sessionPath);
  }
};

export const addMessageToSession = async (userId: string, sessionId: string, role: 'user' | 'model', content: string) => {
  const messagePath = `users/${userId}/sessions/${sessionId}/messages`;
  try {
    await addDoc(collection(db, messagePath), {
      role,
      content,
      createdAt: serverTimestamp(),
    });

    // Update last message and updatedAt in session
    const sessionRef = doc(db, `users/${userId}/sessions/${sessionId}`);
    await setDoc(sessionRef, {
      updatedAt: serverTimestamp(),
      lastMessage: content.substring(0, 50) + (content.length > 50 ? '...' : ''),
    }, { merge: true });

  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, messagePath);
  }
};

export interface FirestoreMessage {
  id: string;
  role: 'user' | 'model';
  content: string;
  createdAt: Timestamp;
}

export const updateSessionCategory = async (userId: string, sessionId: string, category: string) => {
  const sessionPath = `users/${userId}/sessions/${sessionId}`;
  try {
    const sessionRef = doc(db, sessionPath);
    await setDoc(sessionRef, {
      category,
      updatedAt: serverTimestamp(),
    }, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, sessionPath);
  }
};

export const getSessionMessages = async (userId: string, sessionId: string): Promise<FirestoreMessage[] | undefined> => {
  const messagePath = `users/${userId}/sessions/${sessionId}/messages`;
  try {
    const q = query(collection(db, messagePath), orderBy('createdAt', 'asc'));
    const querySnapshot = await getDocs(q);
    return querySnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    })) as FirestoreMessage[];
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, messagePath);
  }
};
