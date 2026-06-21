import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';

export interface DocumentInfo {
  id: string;
  title: string;
  content: string | null;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveUser {
  id: string;
  name: string;
}

export interface AttachmentInfo {
  id: string;
  fileName: string;
  fileSize: number;
  contentType: string;
  uploadedAt: string;
}

interface DocumentState {
  ownedDocuments: DocumentInfo[];
  sharedDocuments: DocumentInfo[];
  currentDocument: DocumentInfo | null;
  activeUsers: ActiveUser[];
  attachments: AttachmentInfo[];
  loading: boolean;
  error: string | null;
}

const initialState: DocumentState = {
  ownedDocuments: [],
  sharedDocuments: [],
  currentDocument: null,
  activeUsers: [],
  attachments: [],
  loading: false,
  error: null,
};

const documentSlice = createSlice({
  name: 'document',
  initialState,
  reducers: {
    setOwnedDocuments(state, action: PayloadAction<DocumentInfo[]>) {
      state.ownedDocuments = action.payload;
    },
    setSharedDocuments(state, action: PayloadAction<DocumentInfo[]>) {
      state.sharedDocuments = action.payload;
    },
    setCurrentDocument(state, action: PayloadAction<DocumentInfo | null>) {
      state.currentDocument = action.payload;
      if (action.payload === null) {
        state.activeUsers = [];
        state.attachments = [];
      }
    },
    setActiveUsers(state, action: PayloadAction<ActiveUser[]>) {
      state.activeUsers = action.payload;
    },
    setAttachments(state, action: PayloadAction<AttachmentInfo[]>) {
      state.attachments = action.payload;
    },
    addAttachment(state, action: PayloadAction<AttachmentInfo>) {
      state.attachments = [action.payload, ...state.attachments];
    },
    setLoading(state, action: PayloadAction<boolean>) {
      state.loading = action.payload;
    },
    setError(state, action: PayloadAction<string | null>) {
      state.error = action.payload;
    },
    updateDocumentTitle(state, action: PayloadAction<{ id: string; title: string }>) {
      const { id, title } = action.payload;
      if (state.currentDocument && state.currentDocument.id === id) {
        state.currentDocument.title = title;
      }
      const ownedIndex = state.ownedDocuments.findIndex((d) => d.id === id);
      if (ownedIndex !== -1) {
        state.ownedDocuments[ownedIndex].title = title;
      }
      const sharedIndex = state.sharedDocuments.findIndex((d) => d.id === id);
      if (sharedIndex !== -1) {
        state.sharedDocuments[sharedIndex].title = title;
      }
    },
    updateDocumentContentState(state, action: PayloadAction<{ id: string; content: string }>) {
      const { id, content } = action.payload;
      if (state.currentDocument && state.currentDocument.id === id) {
        state.currentDocument.content = content;
      }
    },
  },
});

export const {
  setOwnedDocuments,
  setSharedDocuments,
  setCurrentDocument,
  setActiveUsers,
  setAttachments,
  addAttachment,
  setLoading,
  setError,
  updateDocumentTitle,
  updateDocumentContentState,
} = documentSlice.actions;

export default documentSlice.reducer;
