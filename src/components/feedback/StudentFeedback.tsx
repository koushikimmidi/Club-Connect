import React, { useEffect, useState } from 'react';
import { Typography, Box, Grid, Skeleton, Button, Tabs, Tab, Rating, TextField, RadioGroup, FormControlLabel, Radio, Dialog, DialogTitle, DialogContent, DialogActions, IconButton } from '@mui/material';
import { Comment as FeedbackIcon, CheckCircle as CheckCircleIcon, Close as CloseIcon, ThumbUp as ThumbUpIcon } from '@mui/icons-material';
import { GlassCard, GradientButton } from '../shared/DesignSystem';
import { attendanceRepository } from '../../repositories/attendanceRepository';
import { feedbackRepository } from '../../repositories/feedbackRepository';
import { eventRepository } from '../../repositories/eventRepository';
import { useAuth } from '../../context/AuthContext';
import { Event, FeedbackResponse } from '../../types';
import { useToast } from '../../context/ToastContext';
import { useNavigate } from 'react-router-dom';

interface FeedbackItem {
    event: Event;
    response?: FeedbackResponse;
}

export const StudentFeedback: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const { showToast } = useToast();
    
    const [activeTab, setActiveTab] = useState(0);
    const [loading, setLoading] = useState(true);
    const [pendingFeedback, setPendingFeedback] = useState<FeedbackItem[]>([]);
    const [submittedFeedback, setSubmittedFeedback] = useState<FeedbackItem[]>([]);
    
    // Modal states
    const [submitModalOpen, setSubmitModalOpen] = useState(false);
    const [viewModalOpen, setViewModalOpen] = useState(false);
    const [selectedItem, setSelectedItem] = useState<FeedbackItem | null>(null);
    
    // Form states
    const [rating, setRating] = useState<number | null>(5);
    const [comments, setComments] = useState('');
    const [recommend, setRecommend] = useState('yes');
    const [suggestions, setSuggestions] = useState('');
    const [submitting, setSubmitting] = useState(false);

    const loadFeedbackData = async () => {
        if (!user) return;
        try {
            setLoading(true);
            // 1. Fetch attendance records
            const attendanceRecords = await attendanceRepository.getAttendanceByUser(user.userId);
            
            // 2. Fetch all student feedback responses
            const responses = await feedbackRepository.getResponsesByStudent(user.userId);
            
            // 3. Resolve events
            const resolvedItemsRaw = await Promise.all(
                attendanceRecords.map(async (record): Promise<FeedbackItem | null> => {
                    try {
                        const event = await eventRepository.getEventById(record.eventId);
                        if (!event) return null;
                        
                        // Check if feedback exists for this event
                        // We map response based on formId or by checking responses
                        // Since multiple forms may exist, we match by querying the form for the event
                        const form = await feedbackRepository.getFormByEvent(record.eventId);
                        const response = form ? responses.find(r => r.formId === form.formId) : undefined;
                        
                        return { event, response };
                    } catch (e) {
                        console.error('Error resolving event or response:', e);
                        return null;
                    }
                })
            );

            const resolvedItems = resolvedItemsRaw.filter((item): item is FeedbackItem => item !== null);
 
            // 4. Split into pending and submitted
            const pending = resolvedItems.filter(item => !item.response);
            const submitted = resolvedItems.filter(item => !!item.response);
            
            setPendingFeedback(pending);
            setSubmittedFeedback(submitted);
        } catch (error) {
            console.error('Error loading feedback data:', error);
            showToast('Failed to load feedback records.', 'error');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadFeedbackData();
    }, [user]);

    const handleTabChange = (_event: React.SyntheticEvent, newValue: number) => {
        setActiveTab(newValue);
    };

    const openSubmitModal = (item: FeedbackItem) => {
        setSelectedItem(item);
        setRating(5);
        setComments('');
        setRecommend('yes');
        setSuggestions('');
        setSubmitModalOpen(true);
    };

    const openViewModal = (item: FeedbackItem) => {
        setSelectedItem(item);
        setViewModalOpen(true);
    };

    const handleFeedbackSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user || !selectedItem) return;
        
        setSubmitting(true);
        try {
            const eventId = selectedItem.event.eventId;
            
            // 1. Get (or create on first use) the event's feedback form
            const form = await feedbackRepository.ensureDefaultForm(eventId, [
                        { questionId: 'q_comments', questionText: 'Comments', questionType: 'text', required: true },
                        { questionId: 'q_recommend', questionText: 'Would you recommend this event to others?', questionType: 'multiple_choice', options: ['yes', 'no'], required: true },
                        { questionId: 'q_suggestions', questionText: 'Suggestions for future events', questionType: 'text', required: false }
            ]);

            // 2. Submit response
            await feedbackRepository.submitResponse({
                formId: form.formId,
                studentId: user.userId,
                overallRating: rating || 5,
                answers: {
                    q_comments: comments,
                    q_recommend: recommend,
                    q_suggestions: suggestions
                },
                submittedAt: new Date() as any
            });

            showToast('Feedback submitted successfully. Thank you!', 'success');
            setSubmitModalOpen(false);
            
            // Reload lists
            await loadFeedbackData();
        } catch (error) {
            console.error('Error submitting feedback:', error);
            showToast('Failed to submit feedback. Please try again.', 'error');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Box>
            {/* Header */}
            <Box sx={{ mb: 4 }}>
                <Typography variant="h4" sx={{ fontWeight: 600, mb: 0.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <FeedbackIcon sx={{ color: 'var(--accent-text)', fontSize: '2.5rem' }} /> Feedback Center
                </Typography>
                <Typography sx={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                    Share your experience on events you attended to help us improve future gatherings.
                </Typography>
            </Box>

            {/* Tabs */}
            <Box sx={{ borderBottom: 1, borderColor: 'var(--border-light)', mb: 4 }}>
                <Tabs 
                    value={activeTab} 
                    onChange={handleTabChange}
                    sx={{
                        '& .MuiTabs-indicator': {
                            backgroundColor: 'var(--primary)',
                        },
                        '& .MuiTab-root': {
                            textTransform: 'none',
                            fontWeight: 600,
                            fontSize: '0.95rem',
                            color: 'var(--text-muted)',
                            '&.Mui-selected': {
                                color: 'var(--accent-text)',
                            }
                        }
                    }}
                >
                    <Tab label={`Pending Feedback (${pendingFeedback.length})`} />
                    <Tab label={`Submitted Feedback (${submittedFeedback.length})`} />
                </Tabs>
            </Box>

            {/* Tab Panels */}
            {loading ? (
                <Grid container spacing={3}>
                    {[1, 2].map(i => (
                        <Grid item xs={12} key={i}>
                            <Skeleton variant="rectangular" height={100} sx={{ borderRadius: '12px' }} />
                        </Grid>
                    ))}
                </Grid>
            ) : activeTab === 0 ? (
                /* Pending Tab */
                <Grid container spacing={3}>
                    {pendingFeedback.length > 0 ? (
                        pendingFeedback.map((item) => (
                            <Grid item xs={12} key={item.event.eventId}>
                                <GlassCard sx={{
                                    p: 3,
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    flexWrap: 'wrap',
                                    gap: 2,
                                    '&:hover': { borderColor: 'var(--primary)' }
                                }}>
                                    <Box>
                                        <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.5 }}>
                                            {item.event.name}
                                        </Typography>
                                        <Typography variant="body2" sx={{ color: 'var(--text-muted)' }}>
                                            Attended on: {item.event.startTime.toDate().toLocaleDateString()}
                                        </Typography>
                                    </Box>
                                    <GradientButton onClick={() => openSubmitModal(item)}>
                                        Give Feedback
                                    </GradientButton>
                                </GlassCard>
                            </Grid>
                        ))
                    ) : (
                        <Grid item xs={12}>
                            <Box sx={{ 
                                textAlign: 'center', 
                                py: 8, 
                                px: 4, 
                                border: '1px dashed var(--border-light)', 
                                borderRadius: '12px',
                                background: 'var(--bg-card)',
                                backdropFilter: 'blur(10px)'
                            }}>
                                <CheckCircleIcon sx={{ fontSize: '4rem', color: 'var(--stat-rank)', mb: 2 }} />
                                <Typography variant="h6" sx={{ fontWeight: 600, color: 'var(--text-main)', mb: 1 }}>
                                    All Caught Up!
                                </Typography>
                                <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.88rem', mb: 3, maxWidth: 450, mx: 'auto' }}>
                                    You have no pending feedback requests at this time. Participate in more events to share your reviews!
                                </Typography>
                                <GradientButton onClick={() => navigate('/events')}>
                                    Browse Events
                                </GradientButton>
                            </Box>
                        </Grid>
                    )}
                </Grid>
            ) : (
                /* Submitted Tab */
                <Grid container spacing={3}>
                    {submittedFeedback.length > 0 ? (
                        submittedFeedback.map((item) => (
                            <Grid item xs={12} key={item.event.eventId}>
                                <GlassCard sx={{
                                    p: 3,
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    flexWrap: 'wrap',
                                    gap: 2,
                                    '&:hover': { borderColor: 'var(--accent-gold)' }
                                }}>
                                    <Box>
                                        <Typography variant="h6" sx={{ fontWeight: 600, mb: 0.5 }}>
                                            {item.event.name}
                                        </Typography>
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
                                            <Rating value={item.response?.overallRating || 0} readOnly size="small" />
                                            <Typography variant="caption" sx={{ color: 'var(--text-muted)' }}>
                                                Submitted: {item.response?.submittedAt?.toDate().toLocaleDateString()}
                                            </Typography>
                                        </Box>
                                    </Box>
                                    <Button 
                                        variant="outlined"
                                        onClick={() => openViewModal(item)}
                                        sx={{
                                            textTransform: 'none',
                                            borderColor: 'var(--border-light)',
                                            color: 'var(--text-secondary)',
                                            borderRadius: '8px',
                                            fontWeight: 600,
                                            '&:hover': {
                                                bgcolor: 'var(--bg-page)',
                                                borderColor: 'var(--text-dim)'
                                            }
                                        }}
                                    >
                                        View Response
                                    </Button>
                                </GlassCard>
                            </Grid>
                        ))
                    ) : (
                        <Grid item xs={12}>
                            <Box sx={{ 
                                textAlign: 'center', 
                                py: 8, 
                                px: 4, 
                                border: '1px dashed var(--border-light)', 
                                borderRadius: '12px',
                                background: 'var(--bg-card)',
                                backdropFilter: 'blur(10px)'
                            }}>
                                <FeedbackIcon sx={{ fontSize: '4rem', color: 'var(--text-dim)', mb: 2 }} />
                                <Typography variant="h6" sx={{ fontWeight: 600, color: 'var(--text-main)', mb: 1 }}>
                                    No Feedback Submitted Yet
                                </Typography>
                                <Typography sx={{ color: 'var(--text-muted)', fontSize: '0.88rem', mb: 3, maxWidth: 450, mx: 'auto' }}>
                                    Your completed feedback questionnaires will be stored and listed here.
                                </Typography>
                            </Box>
                        </Grid>
                    )}
                </Grid>
            )}

            {/* ─── MODAL: Submit Feedback ─── */}
            <Dialog 
                open={submitModalOpen} 
                onClose={() => setSubmitModalOpen(false)}
                maxWidth="sm"
                fullWidth
                PaperProps={{
                    sx: {
                        borderRadius: '16px',
                        padding: 1.5,
                        background: 'var(--bg-card)',
                        backdropFilter: 'blur(10px)',
                    }
                }}
            >
                <DialogTitle sx={{ fontWeight: 600, fontSize: '1.25rem', pb: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Feedback for {selectedItem?.event.name}</span>
                    <IconButton size="small" onClick={() => setSubmitModalOpen(false)}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                
                <form onSubmit={handleFeedbackSubmit}>
                    <DialogContent sx={{ py: 1 }}>
                        <Box sx={{ mb: 3 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '0.9rem', mb: 1, color: 'var(--text-secondary)' }}>
                                Overall Rating
                            </Typography>
                            <Rating 
                                name="overall-rating" 
                                value={rating} 
                                onChange={(_e, newValue) => setRating(newValue)} 
                                size="large"
                            />
                        </Box>
                        
                        <Box sx={{ mb: 3 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '0.9rem', mb: 1, color: 'var(--text-secondary)' }}>
                                Comments
                            </Typography>
                            <TextField
                                multiline
                                rows={4}
                                fullWidth
                                placeholder="What did you like about the event? What could be improved?"
                                value={comments}
                                onChange={(e) => setComments(e.target.value)}
                                required
                                sx={{
                                    '& .MuiOutlinedInput-root': {
                                        borderRadius: '8px',
                                        bgcolor: 'var(--bg-card)'
                                    }
                                }}
                            />
                        </Box>
                        
                        <Box sx={{ mb: 3 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '0.9rem', mb: 1, color: 'var(--text-secondary)' }}>
                                Would you recommend this event to others?
                            </Typography>
                            <RadioGroup 
                                row 
                                value={recommend} 
                                onChange={(e) => setRecommend(e.target.value)}
                            >
                                <FormControlLabel value="yes" control={<Radio color="primary" />} label="Yes" />
                                <FormControlLabel value="no" control={<Radio color="primary" />} label="No" />
                            </RadioGroup>
                        </Box>
                        
                        <Box sx={{ mb: 2 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '0.9rem', mb: 1, color: 'var(--text-secondary)' }}>
                                Suggestions for future events (Optional)
                            </Typography>
                            <TextField
                                multiline
                                rows={2}
                                fullWidth
                                placeholder="Any topics or formats you'd like to see in future events?"
                                value={suggestions}
                                onChange={(e) => setSuggestions(e.target.value)}
                                sx={{
                                    '& .MuiOutlinedInput-root': {
                                        borderRadius: '8px',
                                        bgcolor: 'var(--bg-card)'
                                    }
                                }}
                            />
                        </Box>
                    </DialogContent>
                    
                    <DialogActions sx={{ px: 3, pb: 2, pt: 1 }}>
                        <Button 
                            onClick={() => setSubmitModalOpen(false)}
                            sx={{ textTransform: 'none', color: 'var(--text-secondary)', fontWeight: 600 }}
                        >
                            Cancel
                        </Button>
                        <GradientButton type="submit" disabled={submitting}>
                            {submitting ? 'Submitting...' : 'Submit Feedback'}
                        </GradientButton>
                    </DialogActions>
                </form>
            </Dialog>

            {/* ─── MODAL: View Submitted Feedback ─── */}
            <Dialog 
                open={viewModalOpen} 
                onClose={() => setViewModalOpen(false)}
                maxWidth="sm"
                fullWidth
                PaperProps={{
                    sx: {
                        borderRadius: '16px',
                        padding: 1.5,
                        background: 'var(--bg-card)',
                        backdropFilter: 'blur(10px)',
                    }
                }}
            >
                <DialogTitle sx={{ fontWeight: 600, fontSize: '1.25rem', pb: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>Your Feedback</span>
                    <IconButton size="small" onClick={() => setViewModalOpen(false)}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                
                <DialogContent sx={{ py: 1 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 600, color: 'var(--accent-text)', mb: 2.5 }}>
                        Event: {selectedItem?.event.name}
                    </Typography>
                    
                    <Box sx={{ mb: 3 }}>
                        <Typography sx={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-muted)', mb: 0.5 }}>
                            Overall Rating
                        </Typography>
                        <Rating value={selectedItem?.response?.overallRating || 0} readOnly size="medium" />
                    </Box>
                    
                    <Box sx={{ mb: 3 }}>
                        <Typography sx={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-muted)', mb: 0.5 }}>
                            Your Comments
                        </Typography>
                        <Typography sx={{ 
                            p: 2, 
                            borderRadius: '8px', 
                            bgcolor: 'var(--bg-page)', 
                            border: '1px solid var(--border-light)',
                            fontSize: '0.9rem', 
                            color: 'var(--text-main)',
                            whiteSpace: 'pre-wrap'
                        }}>
                            {selectedItem?.response?.answers?.q_comments || 'N/A'}
                        </Typography>
                    </Box>
                    
                    <Box sx={{ mb: 3 }}>
                        <Typography sx={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-muted)', mb: 0.5 }}>
                            Recommended?
                        </Typography>
                        <Typography sx={{ fontSize: '0.9rem', fontWeight: 600, color: selectedItem?.response?.answers?.q_recommend === 'yes' ? 'var(--stat-rank)' : 'var(--primary)', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                            <ThumbUpIcon sx={{ fontSize: '1.1rem' }} /> {selectedItem?.response?.answers?.q_recommend === 'yes' ? 'Yes, recommended' : 'No, not recommended'}
                        </Typography>
                    </Box>
                    
                    {selectedItem?.response?.answers?.q_suggestions && (
                        <Box sx={{ mb: 1 }}>
                            <Typography sx={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-muted)', mb: 0.5 }}>
                                Suggestions for future events
                            </Typography>
                            <Typography sx={{ 
                                p: 2, 
                                borderRadius: '8px', 
                                bgcolor: 'var(--bg-page)', 
                                border: '1px solid var(--border-light)',
                                fontSize: '0.9rem', 
                                color: 'var(--text-secondary)',
                                whiteSpace: 'pre-wrap'
                            }}>
                                {selectedItem.response.answers.q_suggestions}
                            </Typography>
                        </Box>
                    )}
                </DialogContent>
                
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button 
                        onClick={() => setViewModalOpen(false)}
                        variant="contained"
                        sx={{ 
                            textTransform: 'none', 
                            bgcolor: 'var(--primary)', 
                            color: 'white', 
                            fontWeight: 600,
                            '&:hover': {
                                bgcolor: 'var(--primary-light)'
                            }
                        }}
                    >
                        Close
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
};
