import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import axios from 'axios';
import { Shield, Play, Square, Mic, MessageSquare, Loader2, AlertCircle, Settings, LogOut, Plus, Trash2, Power, Clock } from 'lucide-react';
import '@/App.css';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;
const WS_URL = BACKEND_URL.replace('https://', 'wss://').replace('http://', 'ws://');

function App() {
  const [step, setStep] = useState('license');
  const [licenseKey, setLicenseKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [remainingTime, setRemainingTime] = useState(0);
  const [isAIRunning, setIsAIRunning] = useState(false);
  const [mode, setMode] = useState('text');
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [displayTime, setDisplayTime] = useState(0);
  
  const wsRef = useRef(null);
  const timerRef = useRef(null);
  const sessionStartRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const messagesEndRef = useRef(null);

  // Admin Panel States
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState(false);
  const [adminKeys, setAdminKeys] = useState([]);
  const [newKeyDays, setNewKeyDays] = useState(0);
  const [newKeyHours, setNewKeyHours] = useState(0);
  const [newKeyMinutes, setNewKeyMinutes] = useState(0);
  const [newKeySeconds, setNewKeySeconds] = useState(0);
  const [generatedKey, setGeneratedKey] = useState('');

  useEffect(() => {
    const savedKey = localStorage.getItem('license_key');
    if (savedKey) {
      verifyAndResume(savedKey);
    }
  }, []);

  useEffect(() => {
    if (isAIRunning) {
      timerRef.current = setInterval(() => {
        setDisplayTime(prev => {
          const newTime = prev - 1;
          if (newTime <= 0) {
            handleStopAI();
            return 0;
          }
          return newTime;
        });
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [isAIRunning]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const verifyAndResume = async (key) => {
    try {
      setLoading(true);
      const response = await axios.post(`${API}/license/verify`, {
        license_key: key
      });

      if (response.data.valid) {
        setLicenseKey(key);
        setRemainingTime(response.data.remaining_time);
        setDisplayTime(response.data.remaining_time);
        localStorage.setItem('license_key', key);
        setStep('dashboard');
      } else {
        setError(response.data.message);
        localStorage.removeItem('license_key');
      }
    } catch (err) {
      setError('Failed to verify license');
      localStorage.removeItem('license_key');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyLicense = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const response = await axios.post(`${API}/license/verify`, {
        license_key: licenseKey
      });

      if (response.data.valid) {
        setRemainingTime(response.data.remaining_time);
        setDisplayTime(response.data.remaining_time);
        localStorage.setItem('license_key', licenseKey);
        setStep('dashboard');
      } else {
        setError(response.data.message);
      }
    } catch (err) {
      setError('Failed to verify license key');
    } finally {
      setLoading(false);
    }
  };

  const handleStartAI = async () => {
    try {
      setLoading(true);
      const response = await axios.post(`${API}/timer/start`, {
        license_key: licenseKey
      });

      if (response.data.success) {
        setIsAIRunning(true);
        setDisplayTime(response.data.remaining_time);
        sessionStartRef.current = Date.now();
        connectWebSocket();
      }
    } catch (err) {
      setError('Failed to start AI session');
    } finally {
      setLoading(false);
    }
  };

  const handleStopAI = async () => {
    const elapsedSeconds = sessionStartRef.current 
      ? Math.floor((Date.now() - sessionStartRef.current) / 1000)
      : 0;

    try {
      const response = await axios.post(`${API}/timer/stop`, {
        license_key: licenseKey,
        elapsed_time: elapsedSeconds
      });

      if (response.data.success) {
        setRemainingTime(response.data.remaining_time);
        setDisplayTime(response.data.remaining_time);
      }
    } catch (err) {
      console.error('Failed to stop timer:', err);
    }

    setIsAIRunning(false);
    sessionStartRef.current = null;
    
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  };

  const handleLogout = () => {
    handleStopAI();
    setLicenseKey('');
    setMessages([]);
    setRemainingTime(0);
    setDisplayTime(0);
    localStorage.removeItem('license_key');
    setStep('license');
  };

  const connectWebSocket = () => {
    if (wsRef.current) return;

    const ws = new WebSocket(`${WS_URL}/api/chat/stream`);
    
    ws.onopen = () => {
      console.log('WebSocket connected');
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      
      if (data.type === 'chunk') {
        setMessages(prev => {
          const newMessages = [...prev];
          const lastMsg = newMessages[newMessages.length - 1];
          
          if (lastMsg && lastMsg.role === 'assistant' && lastMsg.streaming) {
            lastMsg.content += data.content;
            return [...newMessages];
          } else {
            return [...newMessages, {
              role: 'assistant',
              content: data.content,
              streaming: true
            }];
          }
        });
      } else if (data.type === 'done') {
        setMessages(prev => {
          const newMessages = [...prev];
          const lastMsg = newMessages[newMessages.length - 1];
          if (lastMsg) {
            lastMsg.streaming = false;
          }
          return [...newMessages];
        });
        setIsStreaming(false);
      } else if (data.type === 'error') {
        setError(data.message);
        setIsStreaming(false);
      }
    };

    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
      setError('Connection error');
    };

    ws.onclose = () => {
      console.log('WebSocket closed');
    };

    wsRef.current = ws;
  };

  const handleSendMessage = () => {
    if (!inputText.trim() || !isAIRunning || isStreaming) return;

    const userMessage = { role: 'user', content: inputText };
    setMessages(prev => [...prev, userMessage]);
    setInputText('');
    setIsStreaming(true);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        license_key: licenseKey,
        messages: [...messages, userMessage]
      }));
    }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: 'audio/webm'
      });
      
      audioChunksRef.current = [];
      
      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };
      
      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        await processVoiceInput(audioBlob);
        stream.getTracks().forEach(track => track.stop());
      };
      
      mediaRecorder.start();
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
    } catch (err) {
      console.error('Failed to start recording:', err);
      setError('Microphone access denied');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  const processVoiceInput = async (audioBlob) => {
    try {
      setLoading(true);
      
      const formData = new FormData();
      formData.append('audio_file', audioBlob, 'recording.webm');
      
      const transcribeResponse = await axios.post(
        `${API}/voice/transcribe`,
        formData,
        {
          headers: { 'Content-Type': 'multipart/form-data' }
        }
      );
      
      if (transcribeResponse.data.success && transcribeResponse.data.text) {
        const userMessage = { role: 'user', content: transcribeResponse.data.text };
        setMessages(prev => [...prev, userMessage]);
        setIsStreaming(true);
        
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({
            license_key: licenseKey,
            messages: [...messages, userMessage]
          }));
        }
      }
    } catch (err) {
      console.error('Voice processing error:', err);
      setError('Failed to process voice input');
    } finally {
      setLoading(false);
    }
  };

  // Admin Functions
  const handleAdminLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await axios.post(`${API}/admin/login`, {
        password: adminPassword
      });

      if (response.data.success) {
        setIsAdminLoggedIn(true);
        setShowAdminLogin(false);
        setStep('admin');
        loadAdminKeys();
      } else {
        setError(response.data.message);
      }
    } catch (err) {
      setError('Admin login failed');
    } finally {
      setLoading(false);
    }
  };

  const loadAdminKeys = async () => {
    try {
      const response = await axios.post(`${API}/admin/list-keys`, {
        password: adminPassword
      });

      if (response.data.success) {
        setAdminKeys(response.data.keys);
      }
    } catch (err) {
      console.error('Failed to load keys:', err);
    }
  };

  const handleGenerateKey = async () => {
    setError('');
    setGeneratedKey('');
    setLoading(true);

    try {
      const response = await axios.post(`${API}/admin/generate-key`, {
        password: adminPassword,
        days: newKeyDays,
        hours: newKeyHours,
        minutes: newKeyMinutes,
        seconds: newKeySeconds
      });

      if (response.data.success) {
        setGeneratedKey(response.data.license_key);
        setNewKeyDays(0);
        setNewKeyHours(0);
        setNewKeyMinutes(0);
        setNewKeySeconds(0);
        loadAdminKeys();
      }
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to generate key');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleKey = async (licenseKey, currentStatus) => {
    try {
      await axios.post(`${API}/admin/update-key`, {
        password: adminPassword,
        license_key: licenseKey,
        active: !currentStatus
      });
      loadAdminKeys();
    } catch (err) {
      setError('Failed to update key');
    }
  };

  const handleDeleteKey = async (licenseKey) => {
    if (!window.confirm('Are you sure you want to delete this key?')) return;

    try {
      await axios.post(`${API}/admin/delete-key`, {
        password: adminPassword,
        license_key: licenseKey
      });
      loadAdminKeys();
    } catch (err) {
      setError('Failed to delete key');
    }
  };

  const formatTime = (seconds) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const VoiceWaveAnimation = () => (
    <div className="flex items-center justify-center gap-2 h-32">
      {[...Array(20)].map((_, i) => (
        <motion.div
          key={i}
          className="w-1 bg-gradient-to-t from-cyan-500 to-purple-500 rounded-full"
          animate={{
            height: isRecording ? ['20%', '80%', '20%'] : ['10%', '10%', '10%'],
            opacity: isRecording ? [0.5, 1, 0.5] : [0.3, 0.3, 0.3]
          }}
          transition={{
            duration: 1,
            repeat: Infinity,
            delay: i * 0.05,
            ease: 'easeInOut'
          }}
        />
      ))}
    </div>
  );

  // License Entry Page
  if (step === 'license') {
    return (
      <div className="min-h-screen bg-[#030303] relative flex items-center justify-center p-4">
        <div className="grid-background" />
        <div className="noise-texture" />
        
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md"
        >
          <div className="glass-card p-8">
            <div className="flex items-center justify-center mb-8">
              <div className="w-20 h-20 rounded-full bg-cyan-500/10 border border-cyan-500/50 flex items-center justify-center glow-border">
                <Shield className="w-10 h-10 text-cyan-400" />
              </div>
            </div>
            
            <h1 className="text-3xl md:text-4xl font-bold text-center mb-2 uppercase tracking-tight text-white">
              J.A.R.V.I.S AI
            </h1>
            <p className="text-center text-gray-400 text-sm mb-8 font-mono uppercase tracking-widest">
              License Verification
            </p>
            
            <form onSubmit={handleVerifyLicense} className="space-y-6">
              <div>
                <input
                  type="text"
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
                  placeholder="JARVIS-XXXX-XXXX"
                  className="w-full bg-black/50 border border-white/10 text-center text-xl font-mono tracking-wider text-cyan-400 focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/50 placeholder:text-gray-800 rounded-sm h-16 uppercase focus:outline-none shadow-inner"
                  disabled={loading}
                  data-testid="license-key-input"
                />
              </div>
              
              {error && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="bg-red-500/10 border border-red-500/50 rounded-sm p-4 flex items-center gap-2"
                  data-testid="error-message"
                >
                  <AlertCircle className="w-5 h-5 text-red-400" />
                  <span className="text-red-400 text-sm font-mono">{error}</span>
                </motion.div>
              )}
              
              <button
                type="submit"
                disabled={loading || !licenseKey}
                className="w-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/50 hover:bg-cyan-500/20 hover:shadow-[0_0_20px_rgba(0,240,255,0.3)] disabled:opacity-50 disabled:cursor-not-allowed h-14 rounded-sm font-mono font-bold uppercase tracking-widest backdrop-blur-md flex items-center justify-center gap-2"
                data-testid="verify-license-button"
              >
                {loading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  'Verify License'
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowAdminLogin(true)}
                className="w-full bg-purple-500/10 text-purple-400 border border-purple-500/50 hover:bg-purple-500/20 hover:shadow-[0_0_20px_rgba(112,0,255,0.3)] h-12 rounded-sm font-mono font-bold uppercase tracking-widest backdrop-blur-md flex items-center justify-center gap-2"
                data-testid="admin-panel-button"
              >
                <Settings className="w-5 h-5" />
                Admin Panel
              </button>
            </form>
          </div>
        </motion.div>

        {/* Admin Login Modal */}
        <AnimatePresence>
          {showAdminLogin && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-50"
              onClick={() => setShowAdminLogin(false)}
            >
              <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="glass-card p-8 max-w-md w-full"
                onClick={(e) => e.stopPropagation()}
              >
                <h2 className="text-2xl font-bold text-white mb-6 text-center uppercase tracking-tight">
                  Admin Login
                </h2>
                <form onSubmit={handleAdminLogin} className="space-y-4">
                  <input
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Enter admin password"
                    className="w-full bg-black/50 border border-white/10 text-center text-lg font-mono text-white focus:border-purple-500/50 focus:ring-1 focus:ring-purple-500/50 placeholder:text-gray-600 rounded-sm h-14 focus:outline-none"
                    data-testid="admin-password-input"
                  />
                  <button
                    type="submit"
                    disabled={loading || !adminPassword}
                    className="w-full bg-purple-500/10 text-purple-400 border border-purple-500/50 hover:bg-purple-500/20 disabled:opacity-50 h-12 rounded-sm font-mono font-bold uppercase"
                    data-testid="admin-login-button"
                  >
                    {loading ? 'Logging in...' : 'Login'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAdminLogin(false)}
                    className="w-full bg-white/5 text-gray-400 border border-white/10 hover:bg-white/10 h-10 rounded-sm font-mono uppercase text-sm"
                  >
                    Cancel
                  </button>
                </form>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // Admin Panel
  if (step === 'admin') {
    return (
      <div className="min-h-screen bg-[#030303] relative p-4">
        <div className="grid-background" />
        <div className="noise-texture" />
        
        <div className="max-w-6xl mx-auto py-8">
          <div className="flex items-center justify-between mb-8">
            <h1 className="text-3xl font-bold text-white uppercase tracking-tight">Admin Panel</h1>
            <button
              onClick={() => {
                setIsAdminLoggedIn(false);
                setAdminPassword('');
                setStep('license');
              }}
              className="bg-red-500/10 text-red-400 border border-red-500/50 hover:bg-red-500/20 px-6 py-2 rounded-sm font-mono uppercase flex items-center gap-2"
              data-testid="admin-logout-button"
            >
              <LogOut className="w-4 h-4" />
              Logout
            </button>
          </div>

          {error && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="bg-red-500/10 border border-red-500/50 rounded-sm p-4 mb-6 flex items-center gap-2"
            >
              <AlertCircle className="w-5 h-5 text-red-400" />
              <span className="text-red-400 text-sm font-mono">{error}</span>
            </motion.div>
          )}

          {/* Generate Key Section */}
          <div className="glass-card p-6 mb-8">
            <h2 className="text-xl font-bold text-white mb-4 uppercase flex items-center gap-2">
              <Plus className="w-5 h-5 text-cyan-400" />
              Generate License Key
            </h2>
            
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
              <div>
                <label className="text-gray-400 text-sm font-mono uppercase block mb-2">Days</label>
                <input
                  type="number"
                  value={newKeyDays}
                  onChange={(e) => setNewKeyDays(Math.max(0, parseInt(e.target.value) || 0))}
                  className="w-full bg-black/50 border border-white/10 text-white text-center h-12 rounded-sm font-mono focus:border-cyan-500/50 focus:outline-none"
                  min="0"
                  data-testid="key-days-input"
                />
              </div>
              <div>
                <label className="text-gray-400 text-sm font-mono uppercase block mb-2">Hours</label>
                <input
                  type="number"
                  value={newKeyHours}
                  onChange={(e) => setNewKeyHours(Math.max(0, parseInt(e.target.value) || 0))}
                  className="w-full bg-black/50 border border-white/10 text-white text-center h-12 rounded-sm font-mono focus:border-cyan-500/50 focus:outline-none"
                  min="0"
                  max="23"
                  data-testid="key-hours-input"
                />
              </div>
              <div>
                <label className="text-gray-400 text-sm font-mono uppercase block mb-2">Minutes</label>
                <input
                  type="number"
                  value={newKeyMinutes}
                  onChange={(e) => setNewKeyMinutes(Math.max(0, parseInt(e.target.value) || 0))}
                  className="w-full bg-black/50 border border-white/10 text-white text-center h-12 rounded-sm font-mono focus:border-cyan-500/50 focus:outline-none"
                  min="0"
                  max="59"
                  data-testid="key-minutes-input"
                />
              </div>
              <div>
                <label className="text-gray-400 text-sm font-mono uppercase block mb-2">Seconds</label>
                <input
                  type="number"
                  value={newKeySeconds}
                  onChange={(e) => setNewKeySeconds(Math.max(0, parseInt(e.target.value) || 0))}
                  className="w-full bg-black/50 border border-white/10 text-white text-center h-12 rounded-sm font-mono focus:border-cyan-500/50 focus:outline-none"
                  min="0"
                  max="59"
                  data-testid="key-seconds-input"
                />
              </div>
            </div>

            <button
              onClick={handleGenerateKey}
              disabled={loading}
              className="w-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/50 hover:bg-cyan-500/20 disabled:opacity-50 h-12 rounded-sm font-mono font-bold uppercase flex items-center justify-center gap-2"
              data-testid="generate-key-button"
            >
              {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Generate Key'}
            </button>

            {generatedKey && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-4 bg-green-500/10 border border-green-500/50 rounded-sm p-4"
              >
                <p className="text-green-400 font-mono text-sm mb-2">Key Generated Successfully!</p>
                <p className="text-white font-mono text-lg text-center tracking-wider" data-testid="generated-key-display">
                  {generatedKey}
                </p>
              </motion.div>
            )}
          </div>

          {/* Keys List */}
          <div className="glass-card p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold text-white uppercase">License Keys</h2>
              <button
                onClick={loadAdminKeys}
                className="text-cyan-400 hover:text-cyan-300 text-sm font-mono uppercase"
                data-testid="refresh-keys-button"
              >
                Refresh
              </button>
            </div>

            <div className="space-y-3">
              {adminKeys.length === 0 ? (
                <p className="text-gray-500 text-center py-8 font-mono">No keys generated yet</p>
              ) : (
                adminKeys.map((key) => (
                  <div
                    key={key.license_key}
                    className="bg-black/30 border border-white/10 rounded-sm p-4"
                    data-testid={`key-item-${key.license_key}`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-cyan-400 font-mono text-sm">{key.license_key}</span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleToggleKey(key.license_key, key.active)}
                          className={`px-3 py-1 rounded-sm text-xs font-mono uppercase border ${
                            key.active
                              ? 'bg-green-500/10 text-green-400 border-green-500/50'
                              : 'bg-red-500/10 text-red-400 border-red-500/50'
                          }`}
                          data-testid={`toggle-key-${key.license_key}`}
                        >
                          <Power className="w-3 h-3 inline mr-1" />
                          {key.active ? 'Enabled' : 'Disabled'}
                        </button>
                        <button
                          onClick={() => handleDeleteKey(key.license_key)}
                          className="bg-red-500/10 text-red-400 border border-red-500/50 hover:bg-red-500/20 p-2 rounded-sm"
                          data-testid={`delete-key-${key.license_key}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-sm">
                      <div>
                        <span className="text-gray-500 font-mono">Total Time: </span>
                        <span className="text-white font-mono">{formatTime(key.total_time)}</span>
                      </div>
                      <div>
                        <span className="text-gray-500 font-mono">Remaining: </span>
                        <span className="text-white font-mono">{formatTime(key.remaining_time)}</span>
                      </div>
                      <div className="col-span-2">
                        <span className="text-gray-500 font-mono">Status: </span>
                        <span className={`font-mono ${key.is_active ? 'text-yellow-400' : 'text-gray-400'}`}>
                          {key.is_active ? 'In Use' : 'Idle'}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Dashboard (AI Interface)
  return (
    <div className="min-h-screen bg-[#030303] relative flex flex-col">
      <div className="grid-background" />
      <div className="noise-texture" />
      
      {/* Header */}
      <div className="border-b border-white/10 backdrop-blur-md bg-black/20 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Shield className="w-6 h-6 text-cyan-400" />
            <div>
              <h1 className="text-xl font-bold text-white uppercase tracking-tight">J.A.R.V.I.S AI</h1>
              <p className="text-xs text-gray-500 font-mono">{licenseKey}</p>
            </div>
          </div>
          
          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-cyan-400 font-mono text-2xl font-bold" data-testid="timer-display">
                {formatTime(displayTime)}
              </div>
              <div className="text-xs text-gray-500 font-mono uppercase">Time Remaining</div>
            </div>
            
            <button
              onClick={handleLogout}
              className="bg-red-500/10 text-red-400 border border-red-500/50 hover:bg-red-500/20 px-4 py-2 rounded-sm font-mono uppercase flex items-center gap-2"
              data-testid="logout-button"
            >
              <LogOut className="w-4 h-4" />
              Logout
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col max-w-6xl w-full mx-auto p-4">
        {/* Control Panel */}
        <div className="glass-card p-6 mb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              {!isAIRunning ? (
                <button
                  onClick={handleStartAI}
                  disabled={loading || displayTime <= 0}
                  className="bg-cyan-500/10 text-cyan-400 border border-cyan-500/50 hover:bg-cyan-500/20 hover:shadow-[0_0_20px_rgba(0,240,255,0.3)] disabled:opacity-50 disabled:cursor-not-allowed px-8 py-4 rounded-sm font-mono font-bold uppercase flex items-center gap-2"
                  data-testid="start-ai-button"
                >
                  <Play className="w-5 h-5" />
                  Start AI
                </button>
              ) : (
                <button
                  onClick={handleStopAI}
                  className="bg-red-500/10 text-red-400 border border-red-500/50 hover:bg-red-500/20 hover:shadow-[0_0_20px_rgba(255,0,0,0.3)] px-8 py-4 rounded-sm font-mono font-bold uppercase flex items-center gap-2"
                  data-testid="stop-ai-button"
                >
                  <Square className="w-5 h-5" />
                  Stop AI
                </button>
              )}
            </div>

            {isAIRunning && (
              <div className="flex items-center gap-2 bg-black/50 rounded-sm px-4 py-2">
                <button
                  onClick={() => setMode('text')}
                  className={`px-6 py-2 rounded-sm font-mono uppercase text-sm transition-all ${
                    mode === 'text'
                      ? 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/50'
                      : 'text-gray-500 hover:text-gray-300'
                  }`}
                  data-testid="text-mode-button"
                >
                  <MessageSquare className="w-4 h-4 inline mr-2" />
                  Text
                </button>
                <button
                  onClick={() => setMode('voice')}
                  className={`px-6 py-2 rounded-sm font-mono uppercase text-sm transition-all ${
                    mode === 'voice'
                      ? 'bg-purple-500/20 text-purple-400 border border-purple-500/50'
                      : 'text-gray-500 hover:text-gray-300'
                  }`}
                  data-testid="voice-mode-button"
                >
                  <Mic className="w-4 h-4 inline mr-2" />
                  Voice
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Chat/Voice Area */}
        {isAIRunning && (
          <div className="glass-card flex-1 flex flex-col overflow-hidden">
            {mode === 'text' ? (
              <>
                <div className="flex-1 overflow-y-auto p-6 space-y-4" data-testid="chat-messages-container">
                  {messages.length === 0 ? (
                    <div className="h-full flex items-center justify-center">
                      <p className="text-gray-500 font-mono text-center">
                        Start chatting with J.A.R.V.I.S AI...
                      </p>
                    </div>
                  ) : (
                    messages.map((msg, idx) => (
                      <motion.div
                        key={idx}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                        data-testid={`message-${msg.role}-${idx}`}
                      >
                        <div
                          className={`max-w-[80%] p-4 rounded-lg ${
                            msg.role === 'user'
                              ? 'bg-cyan-500/10 border border-cyan-500/50 text-cyan-100'
                              : 'bg-purple-500/10 border border-purple-500/50 text-purple-100'
                          }`}
                        >
                          <p className="font-mono text-sm whitespace-pre-wrap">{msg.content}</p>
                          {msg.streaming && (
                            <span className="inline-block w-2 h-4 bg-purple-400 animate-pulse ml-1" />
                          )}
                        </div>
                      </motion.div>
                    ))
                  )}
                  <div ref={messagesEndRef} />
                </div>

                <div className="border-t border-white/10 p-4">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={inputText}
                      onChange={(e) => setInputText(e.target.value)}
                      onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
                      placeholder="Type your message..."
                      disabled={isStreaming}
                      className="flex-1 bg-black/50 border border-white/10 text-white px-4 py-3 rounded-sm font-mono focus:border-cyan-500/50 focus:outline-none"
                      data-testid="message-input"
                    />
                    <button
                      onClick={handleSendMessage}
                      disabled={!inputText.trim() || isStreaming}
                      className="bg-cyan-500/10 text-cyan-400 border border-cyan-500/50 hover:bg-cyan-500/20 disabled:opacity-50 px-6 py-3 rounded-sm font-mono font-bold uppercase"
                      data-testid="send-message-button"
                    >
                      Send
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-6">
                <VoiceWaveAnimation />
                
                <div className="mt-8 text-center">
                  <p className="text-gray-400 font-mono mb-4">
                    {isRecording ? 'Listening...' : 'Press to speak'}
                  </p>
                  
                  <button
                    onClick={isRecording ? stopRecording : startRecording}
                    disabled={loading}
                    className={`w-24 h-24 rounded-full flex items-center justify-center transition-all ${
                      isRecording
                        ? 'bg-red-500/20 border-2 border-red-500 text-red-400 animate-pulse'
                        : 'bg-purple-500/20 border-2 border-purple-500 text-purple-400 hover:bg-purple-500/30'
                    }`}
                    data-testid="voice-record-button"
                  >
                    <Mic className="w-10 h-10" />
                  </button>
                </div>

                {messages.length > 0 && (
                  <div className="mt-8 w-full max-w-2xl space-y-3">
                    {messages.slice(-3).map((msg, idx) => (
                      <div
                        key={idx}
                        className={`p-3 rounded-lg text-sm font-mono ${
                          msg.role === 'user'
                            ? 'bg-cyan-500/10 border border-cyan-500/30 text-cyan-100'
                            : 'bg-purple-500/10 border border-purple-500/30 text-purple-100'
                        }`}
                      >
                        {msg.content}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
