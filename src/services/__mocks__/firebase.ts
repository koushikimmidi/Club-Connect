// Mock Firebase for testing
export const auth = {} as any;
export const db = {} as any;
export const realtimeDb = {} as any;
export const storage = {} as any;

export const adminDb = {} as any;
export const managerDb = {} as any;
export const studentDb = {} as any;
export const adminRealtimeDb = {} as any;
export const managerRealtimeDb = {} as any;
export const studentRealtimeDb = {} as any;

export const setDatabaseForRole = jest.fn();

export const replicateWrite = jest.fn().mockImplementation(async (operation) => await operation());

export const checkConnectionHealth = jest.fn().mockResolvedValue({
  firestore: true,
  realtimeDatabase: true,
  auth: true,
  storage: true,
  timestamp: new Date(),
});

const app = {} as any;
export default app;
