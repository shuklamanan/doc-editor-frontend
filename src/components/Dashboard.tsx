import React, { useEffect, useState, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../store';
import {
  setOwnedDocuments,
  setSharedDocuments,
} from '../store/documentSlice';
import { logout } from '../store/authSlice';
import { apiRequest } from '../services/api';
import {
  FileText,
  Trash2,
  Upload,
  Plus,
  Search,
  LogOut,
  FolderOpen,
  Users,
  File,
  AlertCircle,
  Loader2,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

interface DashboardProps {
  onOpenDocument: (docId: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ onOpenDocument }) => {
  const dispatch = useDispatch();
  const auth = useSelector((state: RootState) => state.auth);
  const { ownedDocuments, sharedDocuments } = useSelector((state: RootState) => state.document);

  const [activeTab, setActiveTab] = useState<'all' | 'owned' | 'shared'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCollapsed, setIsCollapsed] = useState(() => {
    return localStorage.getItem('sidebar-collapsed') === 'true';
  });

  useEffect(() => {
    localStorage.setItem('sidebar-collapsed', isCollapsed.toString());
  }, [isCollapsed]);

  // Modals state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [creating, setCreating] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  const fetchDocuments = async () => {
    setLoading(true);
    setError(null);
    try {
      const [ownedRes, sharedRes] = await Promise.all([
        apiRequest('/api/documents/owned'),
        apiRequest('/api/documents/shared'),
      ]);

      if (ownedRes.ok && sharedRes.ok) {
        const ownedData = await ownedRes.json();
        const sharedData = await sharedRes.json();
        dispatch(setOwnedDocuments(ownedData));
        dispatch(setSharedDocuments(sharedData));
      } else {
        setError('Failed to fetch documents.');
      }
    } catch (err) {
      setError('Failed to load documents. Connection error.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDocuments();
  }, [dispatch]);

  const handleCreateDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocTitle.trim()) return;

    setCreating(true);
    try {
      const response = await apiRequest('/api/documents', {
        method: 'POST',
        body: JSON.stringify({ title: newDocTitle }),
      });

      const data = await response.json();
      if (response.ok) {
        setCreateModalOpen(false);
        setNewDocTitle('');
        onOpenDocument(data.id);
      } else {
        setError(data.message || 'Failed to create document.');
      }
    } catch (err) {
      setError('Connection error. Failed to create document.');
    } finally {
      setCreating(false);
    }
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const extension = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
    if (!['.txt', '.md', '.docx'].includes(extension)) {
      alert('Only .txt, .md, and .docx files are supported.');
      return;
    }

    setImporting(true);
    setError(null);

    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await apiRequest('/api/documents/import', {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();
      if (response.ok) {
        onOpenDocument(data.id);
      } else {
        setError(data.message || 'Failed to import document.');
      }
    } catch (err) {
      setError('Connection error. Failed to import document.');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeleteDocument = async (e: React.MouseEvent, docId: string) => {
    e.stopPropagation();
    if (!confirm('Are you sure you want to delete this document?')) return;

    try {
      const response = await apiRequest(`/api/documents/${docId}`, {
        method: 'DELETE',
      });

      if (response.ok) {
        fetchDocuments();
      } else {
        const data = await response.json();
        alert(data.message || 'Failed to delete document.');
      }
    } catch (err) {
      alert('Connection error. Failed to delete document.');
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      // ignore
    } finally {
      dispatch(logout());
    }
  };

  const allDocs = [
    ...ownedDocuments.map((d) => ({ ...d, isShared: false })),
    ...sharedDocuments.map((d) => ({ ...d, isShared: true })),
  ];

  const getFilteredDocs = () => {
    let docs = allDocs;
    if (activeTab === 'owned') docs = allDocs.filter((d) => !d.isShared);
    if (activeTab === 'shared') docs = allDocs.filter((d) => d.isShared);

    if (searchQuery.trim()) {
      docs = docs.filter((d) => d.title.toLowerCase().includes(searchQuery.toLowerCase()));
    }
    return docs;
  };

  const displayedDocs = getFilteredDocs();

  return (
    <div className="app-layout">
      <aside className={`sidebar ${isCollapsed ? 'collapsed' : ''}`}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: isCollapsed ? 'center' : 'space-between', width: '100%', gap: '8px' }}>
          <div className="sidebar-logo" style={{ gap: isCollapsed ? '0' : '10px' }}>
            <FileText size={28} />
            {!isCollapsed && <span>CollabDocs</span>}
          </div>
          <button 
            onClick={() => setIsCollapsed(!isCollapsed)} 
            className="btn btn-secondary btn-sm" 
            style={{ padding: '6px', border: 'none', background: 'transparent', display: 'flex', alignItems: 'center', color: 'var(--text-muted)', cursor: 'pointer' }}
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
        </div>

        <ul className="sidebar-menu">
          <li
            className={`menu-item ${activeTab === 'all' ? 'active' : ''}`}
            onClick={() => setActiveTab('all')}
            title={isCollapsed ? "All Documents" : ""}
          >
            <FolderOpen size={18} />
            {!isCollapsed && <span>All Documents</span>}
          </li>
          <li
            className={`menu-item ${activeTab === 'owned' ? 'active' : ''}`}
            onClick={() => setActiveTab('owned')}
            title={isCollapsed ? "My Documents" : ""}
          >
            <File size={18} />
            {!isCollapsed && <span>My Documents</span>}
          </li>
          <li
            className={`menu-item ${activeTab === 'shared' ? 'active' : ''}`}
            onClick={() => setActiveTab('shared')}
            title={isCollapsed ? "Shared with Me" : ""}
          >
            <Users size={18} />
            {!isCollapsed && <span>Shared with Me</span>}
          </li>
        </ul>

        <div className="sidebar-footer">
          {auth.user && (
            <div className="user-badge" style={{ justifyContent: isCollapsed ? 'center' : 'flex-start' }}>
              <div className="user-avatar" title={isCollapsed ? auth.user.fullName : ""}>
                {auth.user.fullName.substring(0, 1).toUpperCase()}
              </div>
              {!isCollapsed && (
                <div className="user-info">
                  <span className="user-name">{auth.user.fullName}</span>
                  <span className="user-email">{auth.user.email}</span>
                </div>
              )}
            </div>
          )}

          <button onClick={handleLogout} className="btn btn-secondary btn-sm" style={{ width: '100%', justifyContent: isCollapsed ? 'center' : 'center' }} title={isCollapsed ? "Log Out" : ""}>
            <LogOut size={14} /> {!isCollapsed && <span>Log Out</span>}
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="main-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', width: '400px' }}>
            <Search size={18} style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              placeholder="Search documents by title..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ border: 'none', background: 'transparent', padding: '8px 0', width: '100%' }}
            />
          </div>

          <div style={{ display: 'flex', gap: '12px' }}>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileImport}
              accept=".txt,.md,.docx"
              style={{ display: 'none' }}
            />
            <button onClick={handleImportClick} className="btn btn-secondary" disabled={importing}>
              {importing ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Upload size={16} />
              )}
              Import (.docx, .txt, .md)
            </button>

            <button onClick={() => setCreateModalOpen(true)} className="btn btn-primary">
              <Plus size={16} /> New Document
            </button>
          </div>
        </header>

        <div className="dashboard-view">
          {error && (
            <div
              style={{
                padding: '16px',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                color: '#ef4444',
                borderRadius: 'var(--radius-md)',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
              }}
            >
              <AlertCircle size={20} />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="flex-center" style={{ flexGrow: 1, flexDirection: 'column', gap: '16px' }}>
              <Loader2 size={36} className="animate-spin" style={{ color: 'var(--primary-color)' }} />
              <p style={{ color: 'var(--text-muted)' }}>Loading documents...</p>
            </div>
          ) : displayedDocs.length > 0 ? (
            <div className="dashboard-grid">
              {displayedDocs.map((doc) => (
                <div key={doc.id} className="doc-card" onClick={() => onOpenDocument(doc.id)}>
                  <div className="doc-card-header">
                    <div className="doc-card-icon">
                      <FileText size={20} />
                    </div>

                    <span className={`badge ${doc.isShared ? 'badge-shared' : 'badge-owner'}`}>
                      {doc.isShared ? 'Shared' : 'Owner'}
                    </span>
                  </div>

                  <div>
                    <h3 className="doc-card-title">{doc.title}</h3>
                    <div className="doc-card-meta" style={{ marginTop: '8px' }}>
                      <span className="doc-card-owner">
                        By {doc.ownerName}
                      </span>
                      <span>
                        Updated {new Date(doc.updatedAt).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {!doc.isShared && (
                    <button
                      onClick={(e) => handleDeleteDocument(e, doc.id)}
                      className="btn btn-secondary btn-sm"
                      style={{
                        position: 'absolute',
                        bottom: '20px',
                        right: '20px',
                        padding: '6px',
                        borderColor: 'transparent',
                        color: '#ef4444',
                      }}
                      title="Delete document"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <FolderOpen size={48} />
              <h3>No documents found</h3>
              <p>Create a new document or import a file to get started.</p>
              <button onClick={() => setCreateModalOpen(true)} className="btn btn-primary btn-sm">
                <Plus size={14} /> Create Document
              </button>
            </div>
          )}
        </div>
      </main>

      {createModalOpen && (
        <div className="modal-overlay" onClick={() => setCreateModalOpen(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>New Document</h2>
              <button className="modal-close" onClick={() => setCreateModalOpen(false)}>
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleCreateDocument} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="docTitle">Document Title</label>
                <input
                  id="docTitle"
                  type="text"
                  placeholder="e.g. Project Plan"
                  value={newDocTitle}
                  onChange={(e) => setNewDocTitle(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setCreateModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={creating}>
                  {creating ? 'Creating...' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
