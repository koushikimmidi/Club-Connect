import '@testing-library/jest-dom';

// Mock Firebase modules for testing
jest.mock('firebase/app', () => ({
  initializeApp: jest.fn(),
}));

jest.mock('firebase/auth', () => ({
  getAuth: jest.fn(),
  connectAuthEmulator: jest.fn(),
}));

jest.mock('firebase/firestore', () => ({
  getFirestore: jest.fn(),
  connectFirestoreEmulator: jest.fn(),
  collection: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn(),
  getDocs: jest.fn(),
  addDoc: jest.fn(),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
  deleteDoc: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
  orderBy: jest.fn(),
  limit: jest.fn(),
  startAfter: jest.fn(),
  Timestamp: {
    now: jest.fn(() => {
      const ms = Date.now();
      return {
        seconds: ms / 1000,
        nanoseconds: 0,
        toMillis: () => ms,
        toDate: () => new Date(ms),
      };
    }),
    fromDate: jest.fn((date: Date) => {
      const ms = date.getTime();
      return {
        seconds: ms / 1000,
        nanoseconds: 0,
        toMillis: () => ms,
        toDate: () => date,
      };
    }),
  },
}));

jest.mock('firebase/database', () => ({
  getDatabase: jest.fn(),
  connectDatabaseEmulator: jest.fn(),
  ref: jest.fn(),
  set: jest.fn(),
  get: jest.fn(),
  onValue: jest.fn(),
  off: jest.fn(),
}));

jest.mock('firebase/storage', () => ({
  getStorage: jest.fn(),
  connectStorageEmulator: jest.fn(),
  ref: jest.fn(),
  uploadBytes: jest.fn(),
  getDownloadURL: jest.fn(),
}));

jest.mock('./services/firebase', () => ({
  auth: {},
  db: {},
  realtimeDb: {},
  storage: {},
  adminDb: {},
  managerDb: {},
  studentDb: {},
  adminRealtimeDb: {},
  managerRealtimeDb: {},
  studentRealtimeDb: {},
  setDatabaseForRole: jest.fn(),
  replicateWrite: jest.fn().mockImplementation(async (operation) => await operation()),
  checkConnectionHealth: jest.fn(),
}));

// Mock environment variables
process.env.VITE_FIREBASE_API_KEY = 'test-api-key';
process.env.VITE_FIREBASE_AUTH_DOMAIN = 'test.firebaseapp.com';
process.env.VITE_FIREBASE_DATABASE_URL = 'https://test.firebaseio.com';
process.env.VITE_FIREBASE_PROJECT_ID = 'test-project';
process.env.VITE_FIREBASE_STORAGE_BUCKET = 'test.appspot.com';
process.env.VITE_FIREBASE_MESSAGING_SENDER_ID = '123456789';
process.env.VITE_FIREBASE_APP_ID = '1:123456789:web:abcdef';
process.env.VITE_USE_FIREBASE_EMULATOR = 'false';
