// GeminiAssistant.tsx
import React, { useState, useEffect, useRef } from 'react';
import { 
    SmartToy, Close, Send, ChatBubble
} from '@mui/icons-material';
import { useNavigate, useLocation } from 'react-router-dom';
import { aiService } from '../../services/aiService';
import { useAuth } from '../../context/AuthContext';
import { clubRepository } from '../../repositories/clubRepository';
import { eventRepository } from '../../repositories/eventRepository';
import './GeminiAssistant.css';

interface Message {
    id: string;
    sender: 'user' | 'gemini';
    text: string;
    timestamp: Date;
}

const getEventDate = (startTime: any): Date => {
    if (!startTime) return new Date();
    if (typeof startTime.toDate === 'function') {
        return startTime.toDate();
    }
    return new Date(startTime);
};

export const GeminiAssistant: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    // Pages with a message box at the bottom: lift the button so it doesn't cover Send.
    const raised = useLocation().pathname.startsWith('/messages');
    
    // UI states
    const [isOpen, setIsOpen] = useState(false);
    
    // Chat states
    const [messages, setMessages] = useState<Message[]>([]);
    const [inputText, setInputText] = useState('');
    const [loading, setLoading] = useState(false);

    // Platform Context state
    const [clubContext, setClubContext] = useState<any>(null);

    const messagesEndRef = useRef<HTMLDivElement>(null);

    // Initial greeting
    useEffect(() => {
        // Remove any Gemini key saved by older versions of the app
        try { localStorage.removeItem('gemini_api_key'); } catch { /* ignore */ }
        const aiOnline = aiService.isAvailable();

        const initialMsg: Message = {
            id: 'init',
            sender: 'gemini',
            text: `Hi there! I am your **Gemini Assistant** 🤖. \n\nI can help you brainstorm club event ideas, write announcement drafts, and help you navigate the ClubConnect platform. \n\n${aiOnline ? '✨ *Ask me anything. AI requests have a small daily limit per person.*' : '💡 *AI is offline right now, so I will answer with built-in templates.*'}`,
            timestamp: new Date()
        };
        setMessages([initialMsg]);
    }, []);

    // Load platform context for intelligent answers
    useEffect(() => {
        if (!user) return;
        
        const loadContext = async () => {
            try {
                const officerClubs = await clubRepository.getClubsByOfficer(user.userId);
                if (officerClubs.length > 0) {
                    const activeClub = officerClubs[0];
                    const events = await eventRepository.getEventsByClub(activeClub.clubId);
                    
                    // Filter and sort upcoming events
                    const now = new Date();
                    const upcoming = events.filter(e => {
                        const date = getEventDate(e.startTime);
                        return date > now;
                    }).sort((a, b) => {
                        const da = getEventDate(a.startTime);
                        const db = getEventDate(b.startTime);
                        return da.getTime() - db.getTime();
                    });

                    setClubContext({
                        userRole: user.role,
                        activeClubName: activeClub.name,
                        memberCount: activeClub.memberIds?.length || 0,
                        recentEvents: events.slice(0, 3).map(e => e.name),
                        upcomingEventsList: upcoming.map(e => ({ name: e.name, id: e.eventId })),
                        upcomingEventsText: upcoming.map(e => `- ${e.name} on ${getEventDate(e.startTime).toDateString()}`).join('\n')
                    });
                } else {
                    setClubContext({
                        userRole: user.role
                    });
                }
            } catch (err) {
                console.error('Failed to load assistant platform context:', err);
            }
        };

        loadContext();
    }, [user]);

    // Scroll to bottom on new messages
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages, loading]);

    const handleSend = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!inputText.trim()) return;

        const userMsg: Message = {
            id: `user-${Date.now()}`,
            sender: 'user',
            text: inputText,
            timestamp: new Date()
        };

        setMessages(prev => [...prev, userMsg]);
        setInputText('');
        setLoading(true);

        try {
            const replyText = await aiService.generateChatResponse(userMsg.text, clubContext);
            const geminiMsg: Message = {
                id: `gemini-${Date.now()}`,
                sender: 'gemini',
                text: replyText,
                timestamp: new Date()
            };
            setMessages(prev => [...prev, geminiMsg]);

            // Scan response for structural JSON actions:
            const actionRegex = /```json-action\n([\s\S]*?)\n```/;
            const match = replyText.match(actionRegex);
            if (match && match[1]) {
                try {
                    const actionObj = JSON.parse(match[1].trim());
                    if (actionObj.action === 'fill-form') {
                        // Redirect to Create Content page
                        navigate('/officer/create-content');
                        // Wait for page rendering initialization, then dispatch action
                        setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('ai-fill-form', { detail: actionObj }));
                        }, 250);
                    }
                } catch (jsonErr) {
                    console.error('Failed to parse json-action payload:', jsonErr);
                }
            }
        } catch (err: any) {
            const errMsg: Message = {
                id: `err-${Date.now()}`,
                sender: 'gemini',
                text: `Sorry, I encountered an error: ${err.message || 'Verification failure.'}`,
                timestamp: new Date()
            };
            setMessages(prev => [...prev, errMsg]);
        } finally {
            setLoading(false);
        }
    };

    /** **bold** and *italic* as React elements, so text from the AI is never treated as HTML. */
    const renderInline = (line: string): React.ReactNode[] =>
        line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean).map((part, i) => {
            if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>;
            if (part.length > 2 && part.startsWith('*') && part.endsWith('*')) return <em key={i}>{part.slice(1, -1)}</em>;
            return <React.Fragment key={i}>{part}</React.Fragment>;
        });

    const renderMarkdown = (text: string) => {
        // Filter out json-action block from the visible chat bubble output
        let cleanText = text;
        const actionRegex = /```json-action\n([\s\S]*?)\n```/;
        cleanText = cleanText.replace(actionRegex, '').trim();

        return cleanText.split('\n').map((line, idx) => {
            const processed = line;

            if (processed.startsWith('> ')) {
                return (
                    <blockquote key={idx} className="md-blockquote">
                        {renderInline(processed.substring(2))}
                    </blockquote>
                );
            }

            if (processed.startsWith('- ') || processed.startsWith('* ')) {
                return (
                    <li key={idx} className="md-li">{renderInline(processed.substring(2))}</li>
                );
            }

            if (processed.startsWith('### ')) {
                return (
                    <h4 key={idx} className="md-h4">{renderInline(processed.substring(4))}</h4>
                );
            }

            return (
                <p key={idx} className="md-p">{renderInline(processed)}</p>
            );
        });
    };

    return (
        <div className={`gemini-assistant-wrapper${raised ? ' raised' : ''}`}>
            {/* Floating Trigger Button (Compact Round Icon) */}
            {!isOpen && (
                <button className="assistant-trigger-btn" onClick={() => setIsOpen(true)} title="AI Assistant">
                    <SmartToy className="pulse-icon" style={{ fontSize: 22 }} />
                </button>
            )}

            {/* Expanded Chat Widget */}
            {isOpen && (
                <div className="assistant-chat-window">
                    {/* Header */}
                    <div className="chat-header">
                        <div className="header-info">
                            <SmartToy fontSize="small" />
                            <div>
                                <h4>Gemini Assistant</h4>
                                <span className="online-indicator">Online</span>
                            </div>
                        </div>
                        <div className="header-actions">
                            <button className="action-btn-icon" onClick={() => setIsOpen(false)} title="Close Chat">
                                <Close fontSize="small" />
                            </button>
                        </div>
                    </div>

                    {/* Messages Area */}
                    <div className="chat-messages-container">
                        {messages.map(msg => (
                            <div key={msg.id} className={`message-bubble-wrapper ${msg.sender}`}>
                                <div className="message-bubble-avatar">
                                    {msg.sender === 'gemini' ? <SmartToy fontSize="small" /> : <ChatBubble fontSize="small" />}
                                </div>
                                <div className="message-bubble-body">
                                    <div className="message-content">
                                        {renderMarkdown(msg.text)}
                                    </div>
                                    <span className="message-timestamp">
                                        {msg.timestamp.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                                    </span>
                                </div>
                            </div>
                        ))}
                        {loading && (
                            <div className="message-bubble-wrapper gemini typing">
                                <div className="message-bubble-avatar">
                                    <SmartToy fontSize="small" />
                                </div>
                                <div className="message-bubble-body">
                                    <div className="typing-dots">
                                        <span></span>
                                        <span></span>
                                        <span></span>
                                    </div>
                                </div>
                            </div>
                        )}
                        <div ref={messagesEndRef} />
                    </div>

                    {/* Chat Input Footer */}
                    <form className="chat-input-footer" onSubmit={handleSend}>
                        <input 
                            type="text" 
                            placeholder="Type a message or request event ideas..."
                            value={inputText}
                            onChange={e => setInputText(e.target.value)}
                            disabled={loading}
                        />
                        <button type="submit" disabled={!inputText.trim() || loading}>
                            <Send fontSize="small" />
                        </button>
                    </form>
                </div>
            )}
        </div>
    );
};
