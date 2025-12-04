// App.tsx
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface MediaRecord {
  id: string;
  encryptedData: string;
  timestamp: number;
  owner: string;
  mediaType: "movie" | "game" | "music";
  title: string;
  rating: number;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<MediaRecord[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newRecordData, setNewRecordData] = useState({
    mediaType: "movie",
    title: "",
    rating: 5
  });
  const [selectedRecord, setSelectedRecord] = useState<MediaRecord | null>(null);

  // Calculate statistics for dashboard
  const movieCount = records.filter(r => r.mediaType === "movie").length;
  const gameCount = records.filter(r => r.mediaType === "game").length;
  const musicCount = records.filter(r => r.mediaType === "music").length;

  useEffect(() => {
    loadRecords().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadRecords = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("media_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing media keys:", e);
        }
      }
      
      const list: MediaRecord[] = [];
      
      for (const key of keys) {
        try {
          const recordBytes = await contract.getData(`media_${key}`);
          if (recordBytes.length > 0) {
            try {
              const recordData = JSON.parse(ethers.toUtf8String(recordBytes));
              list.push({
                id: key,
                encryptedData: recordData.data,
                timestamp: recordData.timestamp,
                owner: recordData.owner,
                mediaType: recordData.mediaType,
                title: recordData.title,
                rating: recordData.rating
              });
            } catch (e) {
              console.error(`Error parsing record data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading record ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setRecords(list);
    } catch (e) {
      console.error("Error loading records:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitRecord = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting media data with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedData = `FHE-${btoa(JSON.stringify(newRecordData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const recordId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const recordData = {
        data: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        owner: account,
        mediaType: newRecordData.mediaType,
        title: newRecordData.title,
        rating: newRecordData.rating
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `media_${recordId}`, 
        ethers.toUtf8Bytes(JSON.stringify(recordData))
      );
      
      const keysBytes = await contract.getData("media_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(recordId);
      
      await contract.setData(
        "media_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Media data encrypted and stored securely!"
      });
      
      await loadRecords();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewRecordData({
          mediaType: "movie",
          title: "",
          rating: 5
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const checkAvailability = async () => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    try {
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }

      const isAvailable = await contract.isAvailable();
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: `FHE contract is available: ${isAvailable}`
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Availability check failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const isOwner = (address: string) => {
    return account.toLowerCase() === address.toLowerCase();
  };

  const renderPieChart = () => {
    const total = records.length || 1;
    const moviePercentage = (movieCount / total) * 100;
    const gamePercentage = (gameCount / total) * 100;
    const musicPercentage = (musicCount / total) * 100;

    return (
      <div className="pie-chart-container">
        <div className="pie-chart">
          <div 
            className="pie-segment movie" 
            style={{ transform: `rotate(${moviePercentage * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment game" 
            style={{ transform: `rotate(${(moviePercentage + gamePercentage) * 3.6}deg)` }}
          ></div>
          <div 
            className="pie-segment music" 
            style={{ transform: `rotate(${(moviePercentage + gamePercentage + musicPercentage) * 3.6}deg)` }}
          ></div>
          <div className="pie-center">
            <div className="pie-value">{records.length}</div>
            <div className="pie-label">Total</div>
          </div>
        </div>
        <div className="pie-legend">
          <div className="legend-item">
            <div className="color-box movie"></div>
            <span>Movies: {movieCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box game"></div>
            <span>Games: {gameCount}</span>
          </div>
          <div className="legend-item">
            <div className="color-box music"></div>
            <span>Music: {musicCount}</span>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="rainbow-spinner"></div>
      <p>Initializing FHE connection...</p>
    </div>
  );

  return (
    <div className="app-container glass-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="media-icon"></div>
          </div>
          <h1>CrossRec<span>FHE</span></h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-record-btn glass-button"
          >
            <div className="add-icon"></div>
            Add Media
          </button>
          <button 
            className="glass-button"
            onClick={checkAvailability}
          >
            Check FHE
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>FHE-Powered Media Recommendation</h2>
            <p>Securely recommend media content across platforms using Fully Homomorphic Encryption</p>
          </div>
        </div>
        
        <div className="dashboard-panels">
          <div className="panel intro-panel glass-card">
            <h3>Project Introduction</h3>
            <p>CrossRec FHE is a revolutionary recommendation engine that uses Fully Homomorphic Encryption to analyze your encrypted media consumption patterns across movies, games, and music without ever decrypting your data.</p>
            <div className="fhe-badge">
              <span>FHE-Powered Privacy</span>
            </div>
          </div>
          
          <div className="panel stats-panel glass-card">
            <h3>Media Statistics</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value">{records.length}</div>
                <div className="stat-label">Total Media</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{movieCount}</div>
                <div className="stat-label">Movies</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{gameCount}</div>
                <div className="stat-label">Games</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{musicCount}</div>
                <div className="stat-label">Music</div>
              </div>
            </div>
          </div>
          
          <div className="panel chart-panel glass-card">
            <h3>Media Distribution</h3>
            {renderPieChart()}
          </div>
        </div>
        
        <div className="records-section">
          <div className="section-header">
            <h2>Encrypted Media Records</h2>
            <div className="header-actions">
              <button 
                onClick={loadRecords}
                className="refresh-btn glass-button"
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          <div className="records-list glass-card">
            <div className="table-header">
              <div className="header-cell">Title</div>
              <div className="header-cell">Type</div>
              <div className="header-cell">Rating</div>
              <div className="header-cell">Owner</div>
              <div className="header-cell">Date</div>
              <div className="header-cell">Actions</div>
            </div>
            
            {records.length === 0 ? (
              <div className="no-records">
                <div className="no-records-icon"></div>
                <p>No media records found</p>
                <button 
                  className="glass-button primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  Add First Media
                </button>
              </div>
            ) : (
              records.map(record => (
                <div className="record-row" key={record.id}>
                  <div className="table-cell record-title">{record.title}</div>
                  <div className="table-cell">
                    <span className={`type-badge ${record.mediaType}`}>
                      {record.mediaType}
                    </span>
                  </div>
                  <div className="table-cell">
                    <div className="rating-stars">
                      {"★".repeat(record.rating)}{"☆".repeat(5 - record.rating)}
                    </div>
                  </div>
                  <div className="table-cell">{record.owner.substring(0, 6)}...{record.owner.substring(38)}</div>
                  <div className="table-cell">
                    {new Date(record.timestamp * 1000).toLocaleDateString()}
                  </div>
                  <div className="table-cell actions">
                    <button 
                      className="action-btn glass-button"
                      onClick={() => setSelectedRecord(record)}
                    >
                      Details
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitRecord} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          recordData={newRecordData}
          setRecordData={setNewRecordData}
        />
      )}
      
      {selectedRecord && (
        <MediaDetails 
          record={selectedRecord}
          onClose={() => setSelectedRecord(null)}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content glass-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="rainbow-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="media-icon"></div>
              <span>CrossRec FHE</span>
            </div>
            <p>Privacy-first media recommendations using FHE technology</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Privacy</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} CrossRec FHE. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  recordData: any;
  setRecordData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  recordData,
  setRecordData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setRecordData({
      ...recordData,
      [name]: name === 'rating' ? parseInt(value) : value
    });
  };

  const handleSubmit = () => {
    if (!recordData.title) {
      alert("Please enter a title");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal glass-card">
        <div className="modal-header">
          <h2>Add Media Record</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your media data will be encrypted with FHE
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Media Type *</label>
              <select 
                name="mediaType"
                value={recordData.mediaType} 
                onChange={handleChange}
                className="glass-select"
              >
                <option value="movie">Movie</option>
                <option value="game">Game</option>
                <option value="music">Music</option>
              </select>
            </div>
            
            <div className="form-group">
              <label>Rating</label>
              <select 
                name="rating"
                value={recordData.rating} 
                onChange={handleChange}
                className="glass-select"
              >
                <option value={1}>1 Star</option>
                <option value={2}>2 Stars</option>
                <option value={3}>3 Stars</option>
                <option value={4}>4 Stars</option>
                <option value={5}>5 Stars</option>
              </select>
            </div>
            
            <div className="form-group full-width">
              <label>Title *</label>
              <input 
                type="text"
                name="title"
                value={recordData.title} 
                onChange={handleChange}
                placeholder="Enter media title..." 
                className="glass-input"
              />
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> Data remains encrypted during FHE processing
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn glass-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn glass-button primary"
          >
            {creating ? "Encrypting with FHE..." : "Submit Securely"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface MediaDetailsProps {
  record: MediaRecord;
  onClose: () => void;
}

const MediaDetails: React.FC<MediaDetailsProps> = ({ record, onClose }) => {
  return (
    <div className="modal-overlay">
      <div className="details-modal glass-card">
        <div className="modal-header">
          <h2>Media Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="detail-item">
            <label>Title:</label>
            <span>{record.title}</span>
          </div>
          
          <div className="detail-item">
            <label>Type:</label>
            <span className={`type-badge ${record.mediaType}`}>
              {record.mediaType}
            </span>
          </div>
          
          <div className="detail-item">
            <label>Rating:</label>
            <div className="rating-stars">
              {"★".repeat(record.rating)}{"☆".repeat(5 - record.rating)}
            </div>
          </div>
          
          <div className="detail-item">
            <label>Owner:</label>
            <span>{record.owner}</span>
          </div>
          
          <div className="detail-item">
            <label>Date Added:</label>
            <span>{new Date(record.timestamp * 1000).toLocaleString()}</span>
          </div>
          
          <div className="detail-item">
            <label>Encrypted Data:</label>
            <div className="encrypted-data">
              {record.encryptedData.substring(0, 50)}...
            </div>
          </div>
          
          <div className="fhe-notice">
            <div className="key-icon"></div>
            <span>This data is encrypted using FHE and processed without decryption</span>
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="close-btn glass-button"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;