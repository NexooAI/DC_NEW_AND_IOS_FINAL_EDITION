import api from './api';

import { themeConfig } from '@/constants/theme.config';
import { logger } from '@/utils/logger';
export interface FAQQuestion {
    id: string;
    question: string;
    answer: string;
    category?: string;
    priority?: number;
    isActive?: boolean;
}

export interface TicketPayload {
    userId?: string | number;
    name?: string;
    email?: string;
    phone?: string;
    subject?: string;
    message?: string;
    referenceType?: string;
    referenceId?: string | number;
    // Compatibility fields:
    question?: string;
    category?: string;
    priority?: 'low' | 'medium' | 'high';
    userInfo?: {
        name?: string;
        email?: string;
        phone?: string;
    };
}

export interface TicketResponse {
    success: boolean;
    ticketId: string;
    message?: string;
    data?: {
        ticketId: string;
        status: string;
        createdAt: string;
        ticketNumber?: string;
    };
}

class FAQService {
    // Fetch FAQ questions from API
    async getFAQQuestions(): Promise<FAQQuestion[]> {
        try {
            const response = await api.get('/faq/questions');
            return response.data.data || response.data;
        } catch (error) {
            logger.error('Error fetching FAQ questions:', error);
            // Return fallback questions if API fails
            return this.getFallbackQuestions();
        }
    }

    // Create support ticket
    async createTicket(payload: TicketPayload): Promise<TicketResponse> {
        try {
            const allowedSubjects = [
                "Scheme Inquiry",
                "Payment Issue",
                "KYC & Account Support",
                "Branch Inquiry",
                "Bill Payment",
                "Advance Gold Inquiry",
                "New Collections",
                "Old Gold Inquiry",
                "Others"
            ];
            let finalSubject = payload.subject || payload.category || 'Others';
            if (!allowedSubjects.includes(finalSubject)) {
                const lowerSubject = finalSubject.toLowerCase();
                if (lowerSubject.includes('old gold')) {
                    finalSubject = 'Old Gold Inquiry';
                } else if (lowerSubject.includes('payment')) {
                    finalSubject = 'Payment Issue';
                } else if (lowerSubject.includes('kyc') || lowerSubject.includes('account')) {
                    finalSubject = 'KYC & Account Support';
                } else if (lowerSubject.includes('scheme') || lowerSubject.includes('inquiry')) {
                    finalSubject = 'Scheme Inquiry';
                } else if (lowerSubject.includes('bill')) {
                    finalSubject = 'Bill Payment';
                } else if (lowerSubject.includes('advance') || lowerSubject.includes('gold')) {
                    finalSubject = 'Advance Gold Inquiry';
                } else if (lowerSubject.includes('collection') || lowerSubject.includes('status')) {
                    finalSubject = 'New Collections';
                } else {
                    finalSubject = 'Others';
                }
            }

            const mappedPayload = {
                userId: payload.userId,
                name: payload.name || payload.userInfo?.name || '',
                phone: payload.phone || payload.userInfo?.phone || '',
                email: payload.email || payload.userInfo?.email || '',
                subject: finalSubject,
                message: payload.message || payload.question || '',
                referenceType: payload.referenceType,
                referenceId: payload.referenceId
            };

            const response = await api.post('/tickets', mappedPayload);
            return response.data;
        } catch (error) {
            logger.error('Error creating ticket:', error);
            throw error;
        }
    }

    // Get all tickets for a user
    async getUserTickets(userId: string | number): Promise<any> {
        try {
            const response = await api.get(`/tickets?userId=${userId}`);
            return response.data;
        } catch (error) {
            logger.error('Error fetching user tickets:', error);
            throw error;
        }
    }

    // Get ticket status
    async getTicketStatus(ticketId: string): Promise<any> {
        try {
            const response = await api.get(`/tickets/${ticketId}`);
            return response.data;
        } catch (error) {
            logger.error('Error fetching ticket status:', error);
            throw error;
        }
    }

    // Fallback questions if API is not available
    private getFallbackQuestions(): FAQQuestion[] {
        return [
            {
                id: "1",
                question: "How to reset my password?",
                answer: "To reset your password, go to the Profile tab, tap on 'Change Password', enter your current password, then set your new password. Make sure to use a strong password with at least 8 characters.",
                category: "Account",
                priority: 1,
                isActive: true,
            },
            {
                id: "2",
                question: "How to update my profile?",
                answer: "You can update your profile by going to the Profile tab and tapping on 'Edit Profile'. You can change your name, email, phone number, and profile picture.",
                category: "Account",
                priority: 1,
                isActive: true,
            },
            {
                id: "3",
                question: "How to check my savings balance?",
                answer: "Your savings balance is displayed on the home screen. You can also go to the Savings tab to see detailed information about your savings schemes and transactions.",
                category: "Savings",
                priority: 1,
                isActive: true,
            },
            {
                id: "4",
                question: "How to make a payment?",
                answer: "To make a payment, go to the home screen and tap on 'Make Payment'. Select your payment method, enter the amount, and follow the on-screen instructions.",
                category: "Payment",
                priority: 1,
                isActive: true,
            },
            {
                id: "5",
                question: "How to contact customer support?",
                answer: `You can contact our customer support${(themeConfig as any).mobile ? ` by calling ${(themeConfig as any).mobile}` : ''}${(themeConfig as any).email ? ` or emailing ${(themeConfig as any).email}` : ''}. Our support team is available 24/7 to help you.`,
                category: "Support",
                priority: 1,
                isActive: true,
            },
            {
                id: "6",
                question: "How to track my transactions?",
                answer: "All your transactions are visible in the Transactions tab. You can filter by date, type, or amount to find specific transactions.",
                category: "Transactions",
                priority: 1,
                isActive: true,
            },
        ];
    }
}

export default new FAQService();
