import React, { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../store';
import {
  setCurrentDocument,
  setActiveUsers,
  setAttachments,
  addAttachment,
  updateDocumentTitle,
  updateDocumentContentState,
} from '../store/documentSlice';
import { apiRequest } from '../services/api';
import { Client } from '@stomp/stompjs';
import SockJS from 'sockjs-client';
import Quill from 'quill';
import 'quill/dist/quill.snow.css';
import {
  ArrowLeft,
  Share2,
  Paperclip,
  Upload,
  Download,
  X,
  Loader2,
  Check,
  AlertCircle,
} from 'lucide-react';

interface EditorProps {
  documentId: string;
  onBack: () => void;
}

export const Editor: React.FC<EditorProps> = ({ documentId, onBack }) => {
  const dispatch = useDispatch();
  const auth = useSelector((state: RootState) => state.auth);
  const { currentDocument, activeUsers, attachments } = useSelector(
    (state: RootState) => state.document
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Editor and WS refs
  const quillRef = useRef<Quill | null>(null);
  const editorContainerRef = useRef<HTMLDivElement>(null);
  const stompClientRef = useRef<Client | null>(null);
  const isLocalChange = useRef(false);

  // UI state
  const [title, setTitle] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareEmail, setShareEmail] = useState('');
  const [sharing, setSharing] = useState(false);
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Debounced auto-save refs
  const saveTimeoutRef = useRef<number | null>(null);
  const renameTimeoutRef = useRef<number | null>(null);

  // Fetch document details first
  const fetchDocumentDetails = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiRequest(`/api/documents/${documentId}`);
      if (response.ok) {
        const data = await response.json();
        dispatch(setCurrentDocument(data));
        setTitle(data.title);

        // Fetch attachments
        const attachmentsRes = await apiRequest(`/api/documents/${documentId}/attachments`);
        if (attachmentsRes.ok) {
          const attachmentsData = await attachmentsRes.json();
          dispatch(setAttachments(attachmentsData));
        }
      } else {
        setError('Failed to load document. You might not have access.');
      }
    } catch (err) {
      setError('Connection error. Failed to load document.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDocumentDetails();

    return () => {
      // Clean up timeouts and close WebSocket
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      if (renameTimeoutRef.current) clearTimeout(renameTimeoutRef.current);

      if (stompClientRef.current) {
        // Send leave message before disconnecting
        try {
          stompClientRef.current.publish({
            destination: `/app/coedit/${documentId}`,
            body: JSON.stringify({
              type: 'LEAVE',
              documentId,
              senderId: auth.user?.id,
              senderName: auth.user?.fullName,
            }),
          });
        } catch (e) {
          // ignore
        }
        stompClientRef.current.deactivate();
      }
      dispatch(setCurrentDocument(null));
    };
  }, [documentId]);

  // Initialise Quill
  useEffect(() => {
    if (loading || error || !editorContainerRef.current || quillRef.current) return;

    // Create Quill container
    const quill = new Quill(editorContainerRef.current, {
      theme: 'snow',
      modules: {
        toolbar: [
          [{ header: [1, 2, 3, false] }],
          ['bold', 'italic', 'underline'],
          [{ list: 'ordered' }, { list: 'bullet' }],
          ['clean'],
        ],
      },
      placeholder: 'Start writing your document...',
    });

    quillRef.current = quill;

    // Set initial content
    if (currentDocument?.content) {
      // FIX 1: Use Quill's API to paste HTML instead of directly mutating innerHTML
      quill.clipboard.dangerouslyPasteHTML(currentDocument.content);
    }

    // Handle local edits
    // FIX 2: Capture the actual 'delta' (the exact text changes made by the user)
    quill.on('text-change', (delta, _oldDelta, source) => {
      if (source === 'user') {
        isLocalChange.current = true;
        const newContent = quill.root.innerHTML;

        // Update local Redux state
        dispatch(updateDocumentContentState({ id: documentId, content: newContent }));

        // 1. Broadcast over WebSocket
        if (stompClientRef.current && stompClientRef.current.connected) {
          stompClientRef.current.publish({
            destination: `/app/coedit/${documentId}`,
            body: JSON.stringify({
              type: 'EDIT',
              documentId,
              senderId: auth.user?.id,
              senderName: auth.user?.fullName,
              content: newContent,
              delta: delta, // FIX 3: Broadcast the delta object for seamless remote syncing
            }),
          });
        }

        // 2. Debounced save to DB
        setIsSaving(true);
        if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = window.setTimeout(async () => {
          try {
            await apiRequest(`/api/documents/${documentId}/content`, {
              method: 'PUT',
              body: JSON.stringify({ content: newContent }),
            });
          } catch (e) {
            // ignore
          } finally {
            setIsSaving(false);
          }
        }, 1500); // 1.5s debounce
      }
    });
  }, [loading, error]);

  // Initialise WebSocket connection
  useEffect(() => {
    if (loading || error || !quillRef.current || stompClientRef.current) return;

    const wsUrl = import.meta.env.VITE_WS_URL || 'http://localhost:8080/ws';
    const socket = new SockJS(wsUrl);
    const client = new Client({
      webSocketFactory: () => socket,
      connectHeaders: {
        token: auth.accessToken || '',
      },
      onConnect: (_frame) => {
        // Subscribe to document edits
        client.subscribe(`/topic/documents/${documentId}`, (message) => {
          const body = JSON.parse(message.body);

          if (body.type === 'EDIT' && body.senderId !== auth.user?.id) {
            const quill = quillRef.current;
            if (quill) {
              isLocalChange.current = false;

              // FIX 4: Apply the delta non-destructively if it exists
              if (body.delta) {
                // 'api' source means this change won't trigger another broadcast
                quill.updateContents(body.delta, 'api');
              } else {
                // Safe fallback just in case delta isn't provided (e.g. old backend data)
                const range = quill.getSelection();
                quill.clipboard.dangerouslyPasteHTML(body.content || '', 'api');
                if (range) {
                  // Restore cursor safely in next tick
                  setTimeout(() => {
                    quill.setSelection(range.index, range.length);
                  }, 0);
                }
              }
            }
          }
        });

        // Subscribe to collaborator presence
        client.subscribe(`/topic/documents/${documentId}/presence`, (message) => {
          const users = JSON.parse(message.body);
          dispatch(setActiveUsers(users));
        });

        // Publish JOIN event
        client.publish({
          destination: `/app/coedit/${documentId}`,
          body: JSON.stringify({
            type: 'JOIN',
            documentId,
            senderId: auth.user?.id,
            senderName: auth.user?.fullName,
          }),
        });
      },
      onStompError: (frame) => {
        console.error('STOMP Error:', frame);
      },
    });

    client.activate();
    stompClientRef.current = client;
  }, [loading, error]);

  // Document Title Renaming (Debounced)
  const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newTitle = e.target.value;
    setTitle(newTitle);
    dispatch(updateDocumentTitle({ id: documentId, title: newTitle }));

    if (renameTimeoutRef.current) clearTimeout(renameTimeoutRef.current);
    renameTimeoutRef.current = window.setTimeout(async () => {
      try {
        await apiRequest(`/api/documents/${documentId}/rename`, {
          method: 'PUT',
          body: JSON.stringify({ title: newTitle }),
        });
      } catch (err) {
        // ignore
      }
    }, 1000); // 1s debounce
  };

  // Document Sharing
  const handleShareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareEmail.trim()) return;

    setSharing(true);
    setShareMessage(null);

    try {
      const response = await apiRequest(`/api/documents/${documentId}/share`, {
        method: 'POST',
        body: JSON.stringify({ email: shareEmail }),
      });

      const data = await response.json();
      if (response.ok) {
        setShareMessage(`Successfully shared with ${shareEmail}!`);
        setShareEmail('');
      } else {
        setShareMessage(`Error: ${data.message}`);
      }
    } catch (err) {
      setShareMessage('Failed to share due to connection error.');
    } finally {
      setSharing(false);
    }
  };

  // Attachment Handling
  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const extension = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
    if (!['.txt', '.md', '.docx'].includes(extension)) {
      alert('Only .txt, .md, and .docx attachments are supported.');
      return;
    }

    setUploading(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await apiRequest(`/api/documents/${documentId}/attachments`, {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();
      if (response.ok) {
        dispatch(addAttachment(data));
      } else {
        alert(data.message || 'Failed to upload attachment.');
      }
    } catch (err) {
      alert('Connection error. Failed to upload attachment.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (attachmentId: string, filename: string) => {
    try {
      const response = await apiRequest(`/api/documents/attachments/${attachmentId}`);
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
      } else {
        alert('Failed to download attachment. You might not have access.');
      }
    } catch (err) {
      alert('Connection error. Failed to download attachment.');
    }
  };

  if (loading) {
    return (
      <div className="flex-center" style={{ flexGrow: 1, flexDirection: 'column', gap: '16px', height: '100vh' }}>
        <Loader2 size={36} className="animate-spin" style={{ color: 'var(--primary-color)' }} />
        <p style={{ color: 'var(--text-muted)' }}>Opening document...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-center" style={{ flexGrow: 1, flexDirection: 'column', gap: '24px', height: '100vh' }}>
        <div style={{ color: '#ef4444', textAlign: 'center' }}>
          <AlertCircle size={48} style={{ marginBottom: '16px' }} />
          <h3>Access Denied / Error</h3>
          <p>{error}</p>
        </div>
        <button onClick={onBack} className="btn btn-primary">
          <ArrowLeft size={16} /> Back to Dashboard
        </button>
      </div>
    );
  }

  // Get collaborator color palette based on name hash
  const getAvatarColor = (name: string) => {
    const colors = ['#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444'];
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
      hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return colors[Math.abs(hash) % colors.length];
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      {/* Editor Header */}
      <header className="main-header" style={{ padding: '0 24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexGrow: 1 }}>
          <button onClick={onBack} className="btn btn-secondary btn-sm" style={{ padding: '8px' }}>
            <ArrowLeft size={16} />
          </button>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <input
              type="text"
              value={title}
              onChange={handleTitleChange}
              style={{
                fontSize: '18px',
                fontWeight: 600,
                border: '1px solid transparent',
                background: 'transparent',
                padding: '2px 8px',
                borderRadius: 'var(--radius-sm)',
                width: '300px',
                fontFamily: 'var(--font-heading)',
              }}
              placeholder="Untitled Document"
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingLeft: '8px' }}>
              {isSaving ? (
                <span style={{ fontSize: '11px', color: 'var(--text-light)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Loader2 size={10} className="animate-spin" /> Auto-saving...
                </span>
              ) : (
                <span style={{ fontSize: '11px', color: '#10b981', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Check size={10} /> Saved to cloud
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Presence Avatars */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <div className="presence-bar">
              {activeUsers
                .filter((u) => u.id !== auth.user?.id)
                .map((u) => (
                  <div
                    key={u.id}
                    className="presence-avatar"
                    style={{ backgroundColor: getAvatarColor(u.name) }}
                    title={u.name}
                  >
                    {u.name.substring(0, 1).toUpperCase()}
                  </div>
                ))}
            </div>
            {activeUsers.filter((u) => u.id !== auth.user?.id).length > 0 && (
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500, marginLeft: '4px' }}>
                {activeUsers.filter((u) => u.id !== auth.user?.id).length} other(s) editing
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '12px' }}>
            <button onClick={() => setShareModalOpen(true)} className="btn btn-secondary btn-sm">
              <Share2 size={14} /> Share
            </button>

            <button onClick={() => setDrawerOpen(!drawerOpen)} className={`btn btn-sm ${drawerOpen ? 'btn-primary' : 'btn-secondary'}`}>
              <Paperclip size={14} /> Attachments ({attachments.length})
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Area */}
      <div style={{ display: 'flex', flexGrow: 1, overflow: 'hidden' }}>
        <div className="editor-workspace">
          <div className="editor-paper">
            <div ref={editorContainerRef} style={{ flexGrow: 1 }} />
          </div>
        </div>

        {/* Attachments Drawer */}
        {drawerOpen && (
          <aside className="editor-drawer">
            <div className="drawer-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Paperclip size={18} /> Attachments
              </h3>
              <button className="modal-close" onClick={() => setDrawerOpen(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="drawer-content">
              {/* Upload Attachment */}
              <label className="upload-dropzone" htmlFor="attachment-upload">
                <Upload size={24} />
                <span>Upload attachment</span>
                <p>Supports .docx, .txt, .md (max 10MB)</p>
                <input
                  id="attachment-upload"
                  type="file"
                  onChange={handleAttachmentUpload}
                  accept=".txt,.md,.docx"
                  style={{ display: 'none' }}
                  disabled={uploading}
                />
              </label>

              {uploading && (
                <div className="flex-center" style={{ gap: '8px' }}>
                  <Loader2 size={16} className="animate-spin" />
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Uploading...</span>
                </div>
              )}

              {attachments.length > 0 ? (
                <ul className="attachment-list">
                  {attachments.map((file) => (
                    <li key={file.id} className="attachment-item">
                      <div className="attachment-info">
                        <span className="attachment-name" title={file.fileName}>
                          {file.fileName}
                        </span>
                        <span className="attachment-size">
                          {(file.fileSize / 1024).toFixed(1)} KB
                        </span>
                      </div>
                      <button
                        onClick={() => handleDownload(file.id, file.fileName)}
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '6px' }}
                        title="Download attachment"
                      >
                        <Download size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div style={{ textAlign: 'center', color: 'var(--text-light)', padding: '24px 0', fontSize: '13px' }}>
                  No file attachments yet.
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Share Modal */}
      {shareModalOpen && (
        <div className="modal-overlay" onClick={() => setShareModalOpen(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Share Document</h2>
              <button className="modal-close" onClick={() => setShareModalOpen(false)}>
                <X size={20} />
              </button>
            </div>

            {shareMessage && (
              <div
                style={{
                  padding: '12px',
                  backgroundColor: shareMessage.startsWith('Error') ? 'rgba(239, 68, 68, 0.1)' : 'rgba(16, 185, 129, 0.1)',
                  color: shareMessage.startsWith('Error') ? '#ef4444' : '#10b981',
                  borderRadius: 'var(--radius-md)',
                  fontSize: '13px',
                  textAlign: 'center',
                }}
              >
                {shareMessage}
              </div>
            )}

            <form onSubmit={handleShareSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="shareEmail">Collaborator Email</label>
                <input
                  id="shareEmail"
                  type="email"
                  placeholder="collaborator@example.com"
                  value={shareEmail}
                  onChange={(e) => setShareEmail(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShareModalOpen(false)}>
                  Done
                </button>
                <button type="submit" className="btn btn-primary" disabled={sharing}>
                  {sharing ? 'Sharing...' : 'Invite'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};