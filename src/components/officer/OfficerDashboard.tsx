import React, { useEffect, useState } from 'react';
import { FormsNotice } from '../forms/FormsNotice';
import { useAuth } from '../../context/AuthContext';
import { clubRepository } from '../../repositories/clubRepository';
import { eventRepository } from '../../repositories/eventRepository';
import { userRepository } from '../../repositories/userRepository';
import { attendanceRepository } from '../../repositories/attendanceRepository';
import { engagementRepository, isEngagementExpired } from '../../repositories/engagementRepository';
import { Club, Event, EventStatus, User, UserRole, Engagement, EngagementResponse } from '../../types';
import { useNavigate } from 'react-router-dom';
import { Timestamp, onSnapshot, doc, query, where, collection } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { 
    Group, Event as EventIcon, TrendingUp, 
    EventAvailable, PersonAdd, RequestQuote, Campaign, 
    History, AccessTime, LocationOn,
    Refresh, Poll, Bookmark, FlashOn, Download
} from '@mui/icons-material';
import { jsPDF } from 'jspdf';
import './OfficerDashboard.css';
import { useThemeMode } from '../../context/ThemeModeContext';
import { venueLabel } from '../../utils/eventUtils';

const MOCK_USERS: User[] = [
    {
        userId: '101',
        email: 'sarah.johnson@university.edu',
        passwordHash: '',
        role: UserRole.CLUB_OFFICER,
        profile: { firstName: 'Sarah', lastName: 'Johnson', email: 'sarah.johnson@university.edu', interests: ['Technology', 'Leadership'], phoneNumber: '555-0101' },
        createdAt: Timestamp.fromDate(new Date(Date.now() - 5 * 24 * 60 * 60 * 1000)),
        lastLogin: Timestamp.now(),
        preferences: { emailNotifications: true, pushNotifications: true, eventReminders: true, clubAnnouncements: true }
    },
    {
        userId: '102',
        email: 'alex.wong@university.edu',
        passwordHash: '',
        role: UserRole.CLUB_OFFICER,
        profile: { firstName: 'Alex', lastName: 'Wong', email: 'alex.wong@university.edu', interests: ['Robotics', 'Design'], phoneNumber: '555-0102' },
        createdAt: Timestamp.fromDate(new Date(Date.now() - 40 * 24 * 60 * 60 * 1000)),
        lastLogin: Timestamp.now(),
        preferences: { emailNotifications: true, pushNotifications: true, eventReminders: true, clubAnnouncements: true }
    },
    {
        userId: '103',
        email: 'emma.davis@university.edu',
        passwordHash: '',
        role: UserRole.CLUB_OFFICER,
        profile: { firstName: 'Emma', lastName: 'Davis', email: 'emma.davis@university.edu', interests: ['Business', 'Marketing'], phoneNumber: '555-0103' },
        createdAt: Timestamp.fromDate(new Date(Date.now() - 60 * 24 * 60 * 60 * 1000)),
        lastLogin: Timestamp.fromDate(new Date(Date.now() - 35 * 24 * 60 * 60 * 1000)),
        preferences: { emailNotifications: true, pushNotifications: true, eventReminders: true, clubAnnouncements: true }
    }
];

const getTimestampMs = (timestamp: any): number => {
    if (!timestamp) return 0;
    if (typeof timestamp.toMillis === 'function') {
        return timestamp.toMillis();
    }
    if (timestamp.seconds !== undefined) {
        return timestamp.seconds * 1000;
    }
    if (typeof timestamp === 'string' || typeof timestamp === 'number') {
        return new Date(timestamp).getTime();
    }
    return 0;
};

const getRelativeTimeString = (timeMs: number): string => {
    if (!timeMs) return 'Recently';
    const diff = Date.now() - timeMs;
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return 'Just now';
    if (minutes < 60) return `${minutes}m ago`;
    if (hours < 24) return `${hours}h ago`;
    if (days === 1) return 'Yesterday';
    return `${days} days ago`;
};

const getEventDateParts = (timestamp: any) => {
    if (!timestamp) return { day: '00', month: 'N/A' };
    let date: Date;
    if (timestamp.toDate) {
        date = timestamp.toDate();
    } else if (timestamp.seconds !== undefined) {
        date = new Date(timestamp.seconds * 1000);
    } else {
        date = new Date(timestamp);
    }
    const day = date.getDate().toString();
    const month = date.toLocaleString('en-US', { month: 'short' }).toUpperCase();
    return { day, month };
};

const formatEventTime = (timestamp: any) => {
    if (!timestamp) return '';
    let date: Date;
    if (timestamp.toDate) {
        date = timestamp.toDate();
    } else if (timestamp.seconds !== undefined) {
        date = new Date(timestamp.seconds * 1000);
    } else {
        date = new Date(timestamp);
    }
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

const formatDeadline = (timestamp: any) => {
    if (!timestamp) return 'No deadline';
    let date: Date;
    if (timestamp.toDate) {
        date = timestamp.toDate();
    } else if (timestamp.seconds !== undefined) {
        date = new Date(timestamp.seconds * 1000);
    } else {
        date = new Date(timestamp);
    }
    return date.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

export const OfficerDashboard: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const [clubs, setClubs] = useState<Club[]>(() => {
        const cached = localStorage.getItem('officerClubs');
        return cached ? JSON.parse(cached) : [];
    });
    const [loading, setLoading] = useState(() => {
        const cached = localStorage.getItem('officerClubs');
        return !cached;
    });
    const isDarkMode = useThemeMode().mode === 'dark';
    const [activeEventTab, setActiveEventTab] = useState<'upcoming' | 'completed'>('upcoming');

    // Dynamic states initialized with cached values
    const [upcomingEvents, setUpcomingEvents] = useState<Event[]>(() => {
        const cached = localStorage.getItem('officerUpcomingEvents');
        return cached ? JSON.parse(cached) : [];
    });
    const [completedEvents, setCompletedEvents] = useState<Event[]>(() => {
        const cached = localStorage.getItem('officerCompletedEvents');
        return cached ? JSON.parse(cached) : [];
    });
    const [newMembersThisWeek, setNewMembersThisWeek] = useState(() => {
        const cached = localStorage.getItem('officerNewMembersThisWeek');
        return cached ? Number(cached) : 0;
    });
    const [engagementRate, setEngagementRate] = useState(() => {
        const cached = localStorage.getItem('officerEngagementRate');
        return cached ? Number(cached) : 78;
    });
    const [recentActivities, setRecentActivities] = useState<any[]>(() => {
        const cached = localStorage.getItem('officerRecentActivities');
        return cached ? JSON.parse(cached) : [];
    });

    // Engagement Analytics states
    const [engagements, setEngagements] = useState<Engagement[]>([]);
    const [engagementResponsesMap, setEngagementResponsesMap] = useState<Record<string, EngagementResponse[]>>({});
    const [expandedEngagementId, setExpandedEngagementId] = useState<string | null>(null);
    const [loadingResponses, setLoadingResponses] = useState<Record<string, boolean>>({});

    // Modal state

    const fetchOfficerData = async (targetClub?: Club) => {
        if (!user) return;
        try {
            let club = targetClub;
            if (!club) {
                const officerClubs = await clubRepository.getClubsByOfficer(user.userId);
                setClubs(officerClubs);
                localStorage.setItem('officerClubs', JSON.stringify(officerClubs));
                if (officerClubs.length === 0) {
                    setLoading(false);
                    return;
                }
                club = officerClubs[0];
            } else {
                setClubs([club]);
                localStorage.setItem('officerClubs', JSON.stringify([club]));
            }

            const firstClub = club;
            
            // 1. Fetch Events
            const allClubEvents = await eventRepository.getEventsByClub(firstClub.clubId);
            const nowMs = Date.now();
            const upcoming = allClubEvents.filter(e => {
                const endMs = getTimestampMs(e.endTime);
                return endMs > nowMs && e.status === EventStatus.ACTIVE;
            });
            const completed = allClubEvents.filter(e => {
                const endMs = getTimestampMs(e.endTime);
                return endMs <= nowMs;
            });

            // Sort upcoming ascending (soonest first)
            upcoming.sort((a, b) => {
                const aT = getTimestampMs(a.startTime);
                const bT = getTimestampMs(b.startTime);
                return aT - bT;
            });

            // Sort completed descending (most recent first)
            completed.sort((a, b) => {
                const aT = getTimestampMs(a.startTime);
                const bT = getTimestampMs(b.startTime);
                return bT - aT;
            });

            setUpcomingEvents(upcoming);
            setCompletedEvents(completed);
            localStorage.setItem('officerUpcomingEvents', JSON.stringify(upcoming));
            localStorage.setItem('officerCompletedEvents', JSON.stringify(completed));



            // 3. Fetch New Members This Week (Optimized: Fetch only the members of the club instead of all users)
            const clubMembers = await Promise.all((firstClub.memberIds || []).map(async id => {
                const mock = MOCK_USERS.find(mu => mu.userId === id);
                if (mock) return mock;
                try {
                    return await userRepository.getUserById(id);
                } catch {
                    return null;
                }
            })).then(results => results.filter((u): u is User => u !== null));

            const oneWeekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
            const weekNewCount = clubMembers.filter(m => {
                const createdMs = getTimestampMs(m.createdAt);
                return createdMs > oneWeekAgo;
            }).length;
            setNewMembersThisWeek(weekNewCount);
            localStorage.setItem('officerNewMembersThisWeek', String(weekNewCount));

            // 4. Fetch Engagements
            let clubEngagements: any[] = [];
            try {
                clubEngagements = await engagementRepository.getEngagementsByClub(firstClub.clubId);
                setEngagements(clubEngagements);
            } catch (err) {
                console.error('Error fetching engagements:', err);
            }

            // 5. Calculate Engagement Rate from completed events using Attendance records
            let engRate: number;
            if (completed.length > 0) {
                try {
                    const completedWithAttendance = await Promise.all(completed.slice(0, 3).map(async e => {
                        const att = await attendanceRepository.getAttendanceByEvent(e.eventId);
                        return { ...e, attendanceCount: att.length };
                    }));
                    const totalReg = completed.slice(0, 3).reduce((sum, e) => sum + (e.registeredCount || 0), 0);
                    const totalAtt = completedWithAttendance.reduce((sum, e) => sum + e.attendanceCount, 0);
                    if (totalReg > 0) {
                        engRate = Math.round((totalAtt / totalReg) * 100);
                    } else {
                        engRate = 0; // fallback
                    }
                } catch (e) {
                    console.error('Error calculating engagement rate:', e);
                    engRate = 0;
                }
            } else {
                engRate = 0;
            }
            setEngagementRate(engRate);
            localStorage.setItem('officerEngagementRate', String(engRate));

            // 6. Build Recent Activity Feed
            const activities: any[] = [];

            // Event creations
            allClubEvents.slice(0, 5).forEach(e => {
                const createdTime = getTimestampMs(e.createdAt) || getTimestampMs(e.startTime);
                activities.push({
                    id: e.eventId,
                    type: 'event',
                    title: `New event created: ${e.name}`,
                    time: createdTime,
                    timeLabel: getRelativeTimeString(createdTime),
                    details: `${e.registeredCount || 0} registered`,
                    icon: 'event'
                });
            });



            // Engagements (Polls, discussions, etc.)
            clubEngagements.slice(0, 5).forEach(eng => {
                const createdTime = getTimestampMs(eng.createdAt);
                const totalVotes = eng.options?.reduce((sum: number, o: any) => sum + (o.votes || 0), 0) ?? 0;
                activities.push({
                    id: eng.engagementId,
                    type: 'engagement',
                    title: `New poll: ${eng.title}`,
                    time: createdTime,
                    timeLabel: getRelativeTimeString(createdTime),
                    details: `${totalVotes} responses`,
                    icon: 'poll'
                });
            });

            // Sort by time descending
            activities.sort((a, b) => b.time - a.time);
            const slicedActivities = activities.slice(0, 4);
            setRecentActivities(slicedActivities);
            localStorage.setItem('officerRecentActivities', JSON.stringify(slicedActivities));
        } catch (error) {
            console.error('Error fetching officer data:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!user) return;
        
        let unsubscribeClub = () => {};
        let unsubscribeEvents = () => {};
        
        const setupRealtimeListener = async () => {
            try {
                const officerClubs = await clubRepository.getClubsByOfficer(user.userId);
                if (officerClubs.length === 0) {
                    setLoading(false);
                    return;
                }
                const initialClub = officerClubs[0];
                
                // Do initial load
                await fetchOfficerData(initialClub);
                
                // Set up snapshot listener on this club document
                unsubscribeClub = onSnapshot(doc(db, 'clubs', initialClub.clubId), async (docSnapshot) => {
                    if (docSnapshot.exists()) {
                        const updatedClub = { ...docSnapshot.data(), clubId: docSnapshot.id } as Club;
                        await fetchOfficerData(updatedClub);
                    }
                });

                // Set up snapshot listener on events collection for this club
                const q = query(
                    collection(db, 'events'),
                    where('clubId', '==', initialClub.clubId)
                );
                unsubscribeEvents = onSnapshot(q, async () => {
                    await fetchOfficerData(initialClub);
                });

            } catch (err) {
                console.error('Error setting up snapshot listener:', err);
                setLoading(false);
            }
        };

        setupRealtimeListener();

        return () => {
            unsubscribeClub();
            unsubscribeEvents();
        };
    }, [user]);

    const refreshDashboard = () => {
        setLoading(true);
        fetchOfficerData();
    };


    const handleToggleExpandEngagement = async (engagementId: string) => {
        if (expandedEngagementId === engagementId) {
            setExpandedEngagementId(null);
            return;
        }

        setExpandedEngagementId(engagementId);

        // Fetch responses if not already loaded
        if (!engagementResponsesMap[engagementId]) {
            try {
                setLoadingResponses(prev => ({ ...prev, [engagementId]: true }));
                const resps = await engagementRepository.getEngagementResponses(engagementId);
                setEngagementResponsesMap(prev => ({ ...prev, [engagementId]: resps }));
            } catch (err) {
                console.error('Error fetching responses for engagement:', err);
            } finally {
                setLoadingResponses(prev => ({ ...prev, [engagementId]: false }));
            }
        }
    };

    const handleExportEngagementPDF = (engagement: Engagement) => {
        const responses = engagementResponsesMap[engagement.engagementId] || [];
        
        try {
            const doc = new jsPDF();
            
            // Header
            doc.setFillColor(107, 15, 26); // Primary maroon color
            doc.rect(0, 0, 210, 30, 'F');
            
            doc.setTextColor(255, 255, 255);
            doc.setFontSize(20);
            doc.setFont('helvetica', 'bold');
            doc.text("ClubConnect - Engagement Report", 15, 20);
            
            // Subtitle
            doc.setTextColor(80, 80, 80);
            doc.setFontSize(10);
            doc.setFont('helvetica', 'normal');
            
            const timestampStr = new Date().toLocaleString();
            doc.text(`Generated on: ${timestampStr}`, 15, 40);
            doc.text(`Club: ${engagement.clubName || 'N/A'}`, 15, 46);
            
            // Divider
            doc.setDrawColor(200, 200, 200);
            doc.line(15, 52, 195, 52);
            
            // Engagement Details
            doc.setTextColor(0, 0, 0);
            doc.setFontSize(14);
            doc.setFont('helvetica', 'bold');
            doc.text("Engagement Information", 15, 62);
            
            doc.setFontSize(11);
            doc.setFont('helvetica', 'bold');
            doc.text("Title: ", 15, 72);
            doc.setFont('helvetica', 'normal');
            doc.text(engagement.title, 35, 72);
            
            doc.setFont('helvetica', 'bold');
            doc.text("Type: ", 15, 78);
            doc.setFont('helvetica', 'normal');
            doc.text(engagement.type, 35, 78);
            
            doc.setFont('helvetica', 'bold');
            doc.text("Status: ", 15, 84);
            doc.setFont('helvetica', 'normal');
            doc.text(engagement.status, 35, 84);
            
            const dateStr = engagement.createdAt?.toDate ? engagement.createdAt.toDate().toLocaleString() : new Date(engagement.createdAt as any).toLocaleString();
            doc.setFont('helvetica', 'bold');
            doc.text("Created: ", 15, 90);
            doc.setFont('helvetica', 'normal');
            doc.text(dateStr, 35, 90);
            
            if (engagement.deadline) {
                const dlStr = engagement.deadline?.toDate ? engagement.deadline.toDate().toLocaleString() : new Date(engagement.deadline as any).toLocaleString();
                doc.setFont('helvetica', 'bold');
                doc.text("Deadline: ", 15, 96);
                doc.setFont('helvetica', 'normal');
                doc.text(dlStr, 35, 96);
            }
            
            doc.setFont('helvetica', 'bold');
            doc.text("Description: ", 15, 104);
            doc.setFont('helvetica', 'normal');
            
            // Handle long descriptions
            const splitDesc = doc.splitTextToSize(engagement.description || 'No description provided.', 180);
            doc.text(splitDesc, 15, 110);
            
            let currentY = 110 + (splitDesc.length * 6) + 10;
            
            // Summary statistics
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(14);
            doc.text("Response Summary", 15, currentY);
            
            doc.setFontSize(11);
            doc.setFont('helvetica', 'normal');
            doc.text(`Total responses received: ${responses.length}`, 15, currentY + 8);
            
            currentY += 18;
            
            // Type-specific analytics
            if (engagement.type === 'POLL' && engagement.options) {
                doc.setFont('helvetica', 'bold');
                doc.setFontSize(12);
                doc.text("Poll Breakdown", 15, currentY);
                
                doc.setFontSize(11);
                doc.setFont('helvetica', 'normal');
                
                const dynamicOptions = engagement.options.map(opt => {
                    const votesCount = responses.filter(r => r.responseValue?.trim().toLowerCase() === opt.text?.trim().toLowerCase()).length;
                    return { ...opt, votes: votesCount };
                });
                const totalVotes = dynamicOptions.reduce((sum, o) => sum + o.votes, 0) || 1;
                
                let optY = currentY + 8;
                dynamicOptions.forEach((opt, idx) => {
                    const votes = opt.votes || 0;
                    const pct = Math.round((votes / totalVotes) * 100);
                    
                    doc.setFont('helvetica', 'bold');
                    doc.text(`${idx + 1}. ${opt.text}`, 15, optY);
                    doc.setFont('helvetica', 'normal');
                    doc.text(`${votes} votes (${pct}%)`, 120, optY);
                    
                    // Draw a visual bar
                    doc.setFillColor(200, 200, 200);
                    doc.rect(15, optY + 2, 100, 4, 'F');
                    
                    doc.setFillColor(201, 151, 58); // Accent gold
                    doc.rect(15, optY + 2, pct, 4, 'F');
                    
                    optY += 12;
                });
                
                currentY = optY + 10;
            }
            
            // Detailed replies table
            if (currentY > 250) {
                doc.addPage();
                currentY = 20;
            }
            
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(14);
            doc.text("Detailed Responses", 15, currentY);
            
            doc.setFontSize(9);
            doc.setFont('helvetica', 'bold');
            doc.text("Student Name", 15, currentY + 10);
            doc.text("Email", 65, currentY + 10);
            doc.text("Date Submitted", 115, currentY + 10);
            doc.text("Response", 155, currentY + 10);
            
            doc.setDrawColor(180, 180, 180);
            doc.line(15, currentY + 12, 195, currentY + 12);
            
            let rowY = currentY + 18;
            doc.setFont('helvetica', 'normal');
            
            responses.forEach((resp) => {
                if (rowY > 275) {
                    doc.addPage();
                    doc.setFont('helvetica', 'bold');
                    doc.text("Student Name", 15, 20);
                    doc.text("Email", 65, 20);
                    doc.text("Date Submitted", 115, 20);
                    doc.text("Response", 155, 20);
                    doc.line(15, 22, 195, 22);
                    rowY = 28;
                    doc.setFont('helvetica', 'normal');
                }
                
                const sName = resp.studentName || 'Unknown';
                const sEmail = resp.studentEmail || 'N/A';
                const sDate = resp.submittedAt?.toDate ? resp.submittedAt.toDate().toLocaleString() : new Date(resp.submittedAt as any).toLocaleString();
                const sVal = resp.responseValue || '';
                
                const nameText = sName.length > 22 ? sName.substring(0, 20) + '..' : sName;
                const emailText = sEmail.length > 25 ? sEmail.substring(0, 23) + '..' : sEmail;
                const valText = sVal.length > 25 ? sVal.substring(0, 23) + '..' : sVal;
                
                doc.text(nameText, 15, rowY);
                doc.text(emailText, 65, rowY);
                doc.text(sDate, 115, rowY);
                doc.text(valText, 155, rowY);
                
                rowY += 8;
            });
            
            if (responses.length === 0) {
                doc.setFont('helvetica', 'italic');
                doc.text("No responses submitted yet.", 15, rowY);
            }
            
            doc.save(`Engagement_Report_${engagement.title.replace(/\s+/g, '_')}.pdf`);
        } catch (pdfError) {
            console.error('Error generating PDF report:', pdfError);
            alert("Failed to export PDF report. Please try again.");
        }
    };

    const renderActivityIcon = (iconName: string) => {
        switch (iconName) {
            case 'person_add': return <PersonAdd />;
            case 'event': return <EventIcon />;
            case 'poll': return <Poll />;
            case 'bookmark': return <Bookmark />;
            default: return <History />;
        }
    };

    if (loading && clubs.length === 0) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '80vh', color: 'var(--accent-text)' }}>
                <h3>Loading President Dashboard...</h3>
            </div>
        );
    }

    if (!loading && clubs.length === 0) return <div style={{ padding: '2rem', textAlign: 'center' }}>You are not an officer of any clubs.</div>;

    const activeClub = clubs[0];

    return (
        <div className={`officer-dashboard-wrapper ${isDarkMode ? 'dark-mode' : ''}`}>
            <div className="main-content">
                <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                    <h2 style={{ margin: 0, color: 'var(--accent-text)', fontSize: '22px' }}>
                        President Dashboard — {activeClub.name}
                    </h2>
                    <div>
                        <button className="btn-custom btn-sm" onClick={refreshDashboard} style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <Refresh fontSize="small" /> Refresh
                        </button>
                    </div>
                </div>

                <FormsNotice />

                {/* Summary Cards */}
                <div className="dashboard-cards">
                    <div className="dashboard-card">
                        <h3><Group /> Club Members</h3>
                        <div className="card-value">{activeClub.memberIds?.length || 0}</div>
                        <div className="card-desc">+{newMembersThisWeek} new members this week</div>
                        <button className="card-link" onClick={() => navigate('/officer/members')}>
                            View all &rarr;
                        </button>
                    </div>
                    
                    <div className="dashboard-card">
                        <h3><EventIcon /> Upcoming Events</h3>
                        <div className="card-value">{upcomingEvents.length}</div>
                        <div className="card-desc">{upcomingEvents.length > 0 ? `${upcomingEvents.length} event(s) scheduled` : 'No upcoming events'}</div>
                        <button className="card-link" onClick={() => navigate('/officer/events')}>
                            View calendar &rarr;
                        </button>
                    </div>
                    
                    <div className="dashboard-card" id="engagement-card">
                        <h3><TrendingUp /> Engagement</h3>
                        <div className="card-value">{engagementRate}%</div>
                        <div className="card-desc">Average attendance rate</div>
                        <button className="card-link" onClick={() => navigate('/officer/members')}>
                            See analytics &rarr;
                        </button>
                    </div>
                    

                </div>

                {/* Quick Actions */}
                <div className="quick-actions">
                    <h3><FlashOn /> Quick Actions</h3>
                    <div className="action-buttons">
                        <div className="action-button" role="button" tabIndex={0} onClick={() => navigate('/officer/create-content?tab=engagement')}>
                            <EventAvailable />
                            <h4>Create Engagement</h4>
                        </div>
                        <div className="action-button" onClick={() => navigate('/reports')}>
                            <RequestQuote />
                            <h4>Generate Report</h4>
                        </div>
                        <div className="action-button" onClick={() => navigate('/messages')}>
                            <Campaign />
                            <h4>Send Announcement</h4>
                        </div>
                    </div>
                </div>

                {/* Dashboard Grid Layout */}
                <div className="dashboard-grid">
                    {/* Left Column: Events & Analytics */}
                    <div className="dashboard-left-col">
                        
                        {/* Events Tabbed Section */}
                        <div className="events-tabs-section">
                            <div className="tabs-header">
                                <button 
                                    type="button"
                                    className={`tab-btn ${activeEventTab === 'upcoming' ? 'active' : ''}`}
                                    onClick={() => setActiveEventTab('upcoming')}
                                >
                                    <EventIcon fontSize="small" /> Upcoming Events ({upcomingEvents.length})
                                </button>
                                <button 
                                    type="button"
                                    className={`tab-btn ${activeEventTab === 'completed' ? 'active' : ''}`}
                                    onClick={() => setActiveEventTab('completed')}
                                >
                                    <History fontSize="small" /> Recently Completed ({completedEvents.length})
                                </button>
                            </div>

                            <div className="tab-content">
                                {activeEventTab === 'upcoming' ? (
                                    <div className="events-list" id="events-list">
                                        {upcomingEvents.length === 0 ? (
                                            <p className="no-data-msg">No upcoming events scheduled.</p>
                                        ) : (
                                            upcomingEvents.slice(0, 3).map(event => {
                                                const { day, month } = getEventDateParts(event.startTime);
                                                return (
                                                    <div className="completed-event-card" key={event.eventId} style={{ borderLeft: '4px solid var(--primary)' }}>
                                                        <div className="completed-event-date" style={{ background: 'var(--primary-glow)', color: 'var(--accent-text)' }}>
                                                            <div className="event-day">{day}</div>
                                                            <div className="event-month">{month}</div>
                                                        </div>
                                                        <div className="event-details">
                                                            <div className="event-title">{event.name}</div>
                                                            <div className="event-meta">
                                                                <span><AccessTime fontSize="small" /> {formatEventTime(event.startTime)}</span>
                                                                <span><LocationOn fontSize="small" /> {venueLabel(event, 'Online', { staff: true })}</span>
                                                                <span><AccessTime fontSize="small" /> Deadline: {formatDeadline(event.registrationDeadline)}</span>
                                                            </div>
                                                        </div>
                                                        <button className="btn-custom btn-sm" onClick={() => navigate('/officer/events')}>Details</button>
                                                    </div>
                                                );
                                            })
                                        )}
                                        {upcomingEvents.length > 0 && (
                                            <button className="view-more-link" onClick={() => navigate('/officer/events')}>
                                                View all upcoming events &rarr;
                                            </button>
                                        )}
                                    </div>
                                ) : (
                                    <div className="events-list" id="completed-events-list">
                                        {completedEvents.length === 0 ? (
                                            <p className="no-data-msg">No recently completed events.</p>
                                        ) : (
                                            completedEvents.slice(0, 3).map(event => {
                                                const { day, month } = getEventDateParts(event.startTime);
                                                return (
                                                    <div className="completed-event-card" key={event.eventId}>
                                                        <div className="completed-event-date">
                                                            <div className="event-day">{day}</div>
                                                            <div className="event-month">{month}</div>
                                                        </div>
                                                        <div className="event-details">
                                                            <div className="event-title">{event.name}</div>
                                                            <div className="event-meta">
                                                                <span><AccessTime fontSize="small" /> {formatEventTime(event.startTime)}</span>
                                                                <span><LocationOn fontSize="small" /> {venueLabel(event, 'Online', { staff: true })}</span>
                                                                <span><AccessTime fontSize="small" /> Deadline: {formatDeadline(event.registrationDeadline)}</span>
                                                            </div>
                                                        </div>
                                                        <button className="btn-custom btn-sm" onClick={() => navigate('/officer/events')}>Details</button>
                                                    </div>
                                                );
                                            })
                                        )}
                                        {completedEvents.length > 0 && (
                                            <button className="view-more-link" onClick={() => navigate('/officer/events')}>
                                                View all past events &rarr;
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Engagement & Poll Analytics */}
                        <div className="engagement-analytics-section">
                            <h3><Poll /> Engagement & Poll Analytics</h3>
                            {engagements.length === 0 ? (
                                <p style={{ padding: '10px 0', color: 'var(--text-muted)' }}>No engagement activities created yet.</p>
                            ) : (
                                <div className="engagement-list">
                                    {engagements.map(eng => {
                                        const isExpanded = expandedEngagementId === eng.engagementId;
                                        const isResponsesLoading = !!loadingResponses[eng.engagementId];
                                        const responses = engagementResponsesMap[eng.engagementId] || [];
                                        const dynamicOptions = eng.options?.map(opt => {
                                            const votesCount = responses.filter(r => r.responseValue?.trim().toLowerCase() === opt.text?.trim().toLowerCase()).length;
                                            return { ...opt, votes: votesCount };
                                        }) || [];
                                        const totalVotes = dynamicOptions.reduce((sum, o) => sum + o.votes, 0);

                                        return (
                                            <div className="engagement-item-card" key={eng.engagementId}>
                                                <div className="engagement-item-header">
                                                    <div>
                                                        <div className="engagement-item-title">{eng.title}</div>
                                                        <div className="engagement-meta-row">
                                                            <span className="engagement-meta-item">
                                                                <strong>Type:</strong> {eng.type}
                                                            </span>
                                                            <span className="engagement-meta-item">
                                                                <strong>Status:</strong>{' '}
                                                                <span style={{
                                                                    color: (isEngagementExpired(eng) || eng.status === 'EXPIRED') ? '#B42318' : '#2F7A52',
                                                                    fontWeight: 600
                                                                }}>
                                                                    {(isEngagementExpired(eng) || eng.status === 'EXPIRED') ? 'EXPIRED' : eng.status}
                                                                </span>
                                                            </span>
                                                            {eng.deadline && (
                                                                <span className="engagement-meta-item">
                                                                    <strong>Deadline:</strong> {formatDeadline(eng.deadline)}
                                                                </span>
                                                            )}
                                                            <span className="engagement-meta-item">
                                                                <strong>Responses:</strong> {isResponsesLoading ? 'Loading...' : responses.length}
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <div style={{ display: 'flex', gap: '8px' }}>
                                                        <button 
                                                            className="btn-custom btn-sm" 
                                                            onClick={() => handleToggleExpandEngagement(eng.engagementId)}
                                                        >
                                                            {isExpanded ? 'Hide Details' : 'View Analytics'}
                                                        </button>
                                                        {isExpanded && (
                                                            <button 
                                                                className="btn-custom btn-sm" 
                                                                style={{ background: 'var(--accent-gold)', boxShadow: '0 2px 8px rgba(245,165,36,0.3)', color: 'white' }}
                                                                onClick={() => handleExportEngagementPDF(eng)}
                                                            >
                                                                <Download fontSize="inherit" style={{ marginRight: '4px' }} /> Export PDF
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>

                                                {isExpanded && (
                                                    <div className="engagement-expanded-content">
                                                        {isResponsesLoading ? (
                                                            <p style={{ fontStyle: 'italic', color: 'var(--text-muted)' }}>Loading replies...</p>
                                                        ) : (
                                                            <div>
                                                                {eng.type === 'POLL' && eng.options && (
                                                                    <div className="poll-analytics-bars" style={{ marginBottom: '24px' }}>
                                                                        <h4 style={{ marginBottom: '12px', fontSize: '14px', fontWeight: '600' }}>Vote Breakdown</h4>
                                                                        {dynamicOptions.map((opt, oIdx) => {
                                                                            const votes = opt.votes || 0;
                                                                            const percentage = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
                                                                            return (
                                                                                <div className="poll-bar-row" key={oIdx} style={{ marginBottom: '10px' }}>
                                                                                    <div className="poll-bar-label" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '4px' }}>
                                                                                        <span>{opt.text}</span>
                                                                                        <strong>{votes} votes ({percentage}%)</strong>
                                                                                    </div>
                                                                                    <div className="poll-bar-track" style={{ height: '8px', background: 'var(--border-light, var(--border-light))', borderRadius: '4px', overflow: 'hidden' }}>
                                                                                        <div 
                                                                                            className="poll-bar-fill" 
                                                                                            style={{ width: `${percentage}%`, height: '100%', background: 'var(--accent-gold)' }}
                                                                                        ></div>
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}

                                                                <div className="responses-table-wrapper">
                                                                    <h4 style={{ marginBottom: '10px', fontSize: '14px', fontWeight: '600' }}>Student Responses</h4>
                                                                    {responses.length === 0 ? (
                                                                        <p style={{ fontStyle: 'italic', color: 'var(--text-muted)', marginTop: '8px' }}>No responses submitted yet.</p>
                                                                    ) : (
                                                                        <table className="responses-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                                                                            <thead>
                                                                                <tr style={{ background: 'rgba(0, 0, 0, 0.02)' }}>
                                                                                    <th style={{ padding: '8px 12px', textAlign: 'left', borderBottom: '1px solid var(--border-light, var(--border-light))' }}>Student Name</th>
                                                                                    <th style={{ padding: '8px 12px', textAlign: 'left', borderBottom: '1px solid var(--border-light, var(--border-light))' }}>Email</th>
                                                                                    <th style={{ padding: '8px 12px', textAlign: 'left', borderBottom: '1px solid var(--border-light, var(--border-light))' }}>Date Submitted</th>
                                                                                    <th style={{ padding: '8px 12px', textAlign: 'left', borderBottom: '1px solid var(--border-light, var(--border-light))' }}>Response</th>
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody>
                                                                                {responses.map(r => (
                                                                                    <tr key={r.responseId}>
                                                                                        <td style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-light, var(--border-light))' }}>{r.studentName}</td>
                                                                                        <td style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-light, var(--border-light))' }}>{r.studentEmail}</td>
                                                                                        <td style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-light, var(--border-light))' }}>{r.submittedAt?.toDate ? r.submittedAt.toDate().toLocaleString() : new Date(r.submittedAt as any).toLocaleString()}</td>
                                                                                        <td style={{ padding: '8px 12px', borderBottom: '1px solid var(--border-light, var(--border-light))' }}>{r.responseValue}</td>
                                                                                    </tr>
                                                                                ))}
                                                                            </tbody>
                                                                        </table>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                    </div>

                    {/* Right Column: Recent Activity */}
                    <div className="dashboard-right-col">
                        <div className="activity-feed">
                            <h3><History /> Recent Activity</h3>
                            {recentActivities.length === 0 ? (
                                <p style={{ padding: '10px 0', color: 'var(--text-muted)' }}>No recent activity logged for this club.</p>
                            ) : (
                                recentActivities.map((activity, idx) => (
                                    <div className="activity-item" key={activity.id || idx}>
                                        <div className="activity-icon">
                                            {renderActivityIcon(activity.icon)}
                                        </div>
                                        <div className="activity-content">
                                            <div className="activity-title">{activity.title}</div>
                                            <div className="activity-meta">
                                                <span><AccessTime fontSize="small" /> {activity.timeLabel}</span>
                                                {activity.details && <span><Group fontSize="small" /> {activity.details}</span>}
                                            </div>
                                        </div>
                                    </div>
                                ))
                            )}

                            <button className="card-link" style={{ marginTop: '15px' }} onClick={() => navigate('/officer/members')}>
                                View all member analytics &rarr;
                            </button>
                        </div>
                    </div>
                </div>
            </div>

        </div>
    );
};
