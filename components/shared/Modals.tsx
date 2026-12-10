import React, { useState, useEffect, useRef } from 'react';

export const Modal: React.FC<React.PropsWithChildren<{title: string, onClose: () => void}>> = ({ title, onClose, children }) => {
    const modalRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    useEffect(() => {
        const modalNode = modalRef.current;
        if (!modalNode) return;

        const focusableElements = modalNode.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        const handleTabKeyPress = (event: KeyboardEvent) => {
            if (event.key === 'Tab') {
                if (event.shiftKey) { // Shift+Tab
                    if (document.activeElement === firstElement) {
                        lastElement.focus();
                        event.preventDefault();
                    }
                } else { // Tab
                    if (document.activeElement === lastElement) {
                        firstElement.focus();
                        event.preventDefault();
                    }
                }
            }
        };
        
        if (firstElement) {
            firstElement.focus();
        }
        modalNode.addEventListener('keydown', handleTabKeyPress);
        return () => modalNode.removeEventListener('keydown', handleTabKeyPress);
    }, []);
    
    return (
        <div className="absolute inset-0 bg-slate-900/30 dark:bg-black/60 backdrop-blur-md flex items-center justify-center p-4 z-50 animation-fade-in" role="dialog" aria-modal="true" aria-labelledby="modal-title">
            <div ref={modalRef} className="liquid-glass-card rounded-3xl p-6 w-full max-w-sm animation-scale-in">
                <div className="flex justify-between items-center mb-4">
                    <h2 id="modal-title" className="text-xl font-bold text-gray-900 dark:text-gray-100">{title}</h2>
                    <button onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full liquid-glass-icon-btn flex items-center justify-center text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white text-xl font-bold leading-none">&times;</button>
                </div>
                {children}
            </div>
        </div>
    );
};

export const DeleteConfirmationModal: React.FC<{ onCancel: () => void; onDeleteForMe: () => void; onDeleteForEveryone: () => void; }> = ({ onCancel, onDeleteForMe, onDeleteForEveryone }) => {
    return (
        <Modal title="Delete Message" onClose={onCancel}>
            <p className="text-gray-600 dark:text-gray-300 mb-6">Are you sure you want to delete this message?</p>
            <div className="flex justify-end space-x-2">
                <button onClick={onCancel} className="px-4 py-2 text-gray-700 dark:text-gray-200 rounded-full hover:bg-white/40 dark:hover:bg-white/10 font-semibold">Cancel</button>
                <button onClick={onDeleteForMe} className="px-4 py-2 bg-sky-500/90 liquid-glass-btn text-white rounded-full hover:bg-sky-500 font-semibold">Delete for me</button>
                <button onClick={onDeleteForEveryone} className="px-4 py-2 bg-rose-500/90 liquid-glass-btn text-white rounded-full hover:bg-rose-500 font-semibold">Delete for everyone</button>
            </div>
        </Modal>
    );
};

const getLocalDateInputValue = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

export const DateRangeModal: React.FC<{ onClose: () => void; onCapture: (start: string, end: string) => void; }> = ({ onClose, onCapture }) => {
    const today = getLocalDateInputValue();
    const [startDate, setStartDate] = useState(today);
    const [endDate, setEndDate] = useState(today);
    const [error, setError] = useState('');

    const handleCapture = () => {
        if (!startDate || !endDate) {
            setError('Please select both a start and end date.');
            return;
        }
        if (new Date(startDate) > new Date(endDate)) {
            setError('Start date cannot be after the end date.');
            return;
        }
        setError('');
        onCapture(startDate, endDate);
    };
    
    return (
        <Modal title="Select Date Range" onClose={onClose}>
            <div className="space-y-4">
                <div>
                    <label htmlFor="startDate" className="block text-sm font-medium text-gray-700 dark:text-gray-300">Start Date</label>
                    <input
                        type="date"
                        id="startDate"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="mt-1 block w-full p-2.5 liquid-glass-input rounded-2xl focus:ring-2 focus:ring-emerald-400 outline-none text-gray-900 dark:text-white"
                    />
                </div>
                <div>
                    <label htmlFor="endDate" className="block text-sm font-medium text-gray-700 dark:text-gray-300">End Date</label>
                    <input
                        type="date"
                        id="endDate"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="mt-1 block w-full p-2.5 liquid-glass-input rounded-2xl focus:ring-2 focus:ring-emerald-400 outline-none text-gray-900 dark:text-white"
                    />
                </div>
            </div>
            {error && <p role="alert" className="text-red-500 text-sm mt-2 text-center">{error}</p>}
            <div className="mt-6 flex justify-end space-x-2">
                <button onClick={onClose} className="px-4 py-2 text-emerald-600 dark:text-emerald-400 rounded-full hover:bg-white/40 dark:hover:bg-white/10 font-semibold">Cancel</button>
                <button onClick={handleCapture} className="px-5 py-2 bg-emerald-500/90 liquid-glass-btn text-white rounded-full hover:bg-emerald-500 font-semibold">Capture</button>
            </div>
        </Modal>
    );
};
