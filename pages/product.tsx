"use client"

import { useState, FormEvent } from 'react';
import Head from 'next/head';
import Image from 'next/image';
import { useAuth } from '@clerk/nextjs';
import DatePicker from 'react-datepicker';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { fetchEventSource } from '@microsoft/fetch-event-source';
import { Protect, PricingTable, UserButton } from '@clerk/nextjs';

const EMAIL_DRAFT_HEADING = '### Draft of email to patient in patient-friendly language';

function extractPatientEmailDraft(markdown: string) {
    const draftStart = markdown.indexOf(EMAIL_DRAFT_HEADING);
    if (draftStart === -1) {
        return '';
    }

    const draftWithHeading = markdown.slice(draftStart + EMAIL_DRAFT_HEADING.length);
    const nextHeading = draftWithHeading.search(/\n#{1,6}\s+/);
    const draft = nextHeading === -1 ? draftWithHeading : draftWithHeading.slice(0, nextHeading);

    return draft.trim();
}

function MediRagaLogo() {
    return (
        <div className="flex items-center gap-3">
            <Image src="/mediraga-logo.svg" alt="MediRaga" width={44} height={44} className="rounded-xl shadow-sm" />
            <div>
                <p className="text-lg font-bold leading-tight text-gray-900 dark:text-gray-100">MediRaga</p>
                <p className="text-xs font-medium uppercase text-teal-700 dark:text-teal-300">
                    Consultation Service
                </p>
            </div>
        </div>
    );
}

function ConsultationForm() {
    const { getToken } = useAuth();

    // Form state
    const [patientName, setPatientName] = useState('');
    const [patientEmail, setPatientEmail] = useState('');
    const [visitDate, setVisitDate] = useState<Date | null>(new Date());
    const [notes, setNotes] = useState('');

    // Streaming state
    const [output, setOutput] = useState('');
    const [loading, setLoading] = useState(false);
    const [sendingEmail, setSendingEmail] = useState(false);
    const [sendStatus, setSendStatus] = useState('');
    const [sendError, setSendError] = useState('');

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        setOutput('');
        setSendStatus('');
        setSendError('');
        setLoading(true);

        const jwt = await getToken();
        if (!jwt) {
            setOutput('Authentication required');
            setLoading(false);
            return;
        }

        const controller = new AbortController();
        let buffer = '';

        await fetchEventSource('/api/consultation', {
            signal: controller.signal,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${jwt}`,
            },
            body: JSON.stringify({
                patient_name: patientName,
                patient_email: patientEmail,
                date_of_visit: visitDate?.toISOString().slice(0, 10),
                notes,
            }),
            onmessage(ev) {
                buffer += ev.data;
                setOutput(buffer);
            },
            onclose() { 
                setLoading(false); 
            },
            onerror(err) {
                console.error('SSE error:', err);
                controller.abort();
                setLoading(false);
            },
        });
    }

    async function handleSendEmail() {
        setSendStatus('');
        setSendError('');

        const emailBody = extractPatientEmailDraft(output);
        if (!emailBody) {
            setSendError('The patient email draft could not be found. Please regenerate the summary.');
            return;
        }

        const jwt = await getToken();
        if (!jwt) {
            setSendError('Authentication required');
            return;
        }

        setSendingEmail(true);
        try {
            const response = await fetch('/api/send-email', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${jwt}`,
                },
                body: JSON.stringify({
                    patient_name: patientName,
                    patient_email: patientEmail,
                    date_of_visit: visitDate?.toISOString().slice(0, 10),
                    email_body: emailBody,
                }),
            });

            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(payload.detail || 'Unable to send email');
            }

            setSendStatus(`Email sent to ${patientEmail}`);
        } catch (error) {
            setSendError(error instanceof Error ? error.message : 'Unable to send email');
        } finally {
            setSendingEmail(false);
        }
    }

    return (
        <div className="container mx-auto px-4 py-12 max-w-3xl">
            <div className="mb-8 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <MediRagaLogo />
                    <h1 className="mt-6 text-4xl font-bold text-gray-900 dark:text-gray-100">
                        Consultation Notes
                    </h1>
                </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6 bg-white dark:bg-gray-800 rounded-xl shadow-lg p-8">
                <div className="space-y-2">
                    <label htmlFor="patient" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Patient Name
                    </label>
                    <input
                        id="patient"
                        type="text"
                        required
                        value={patientName}
                        onChange={(e) => setPatientName(e.target.value)}
                        className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:text-white"
                        placeholder="Enter patient's full name"
                    />
                </div>

                <div className="space-y-2">
                    <label htmlFor="patient-email" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Patient Email
                    </label>
                    <input
                        id="patient-email"
                        type="email"
                        required
                        value={patientEmail}
                        onChange={(e) => setPatientEmail(e.target.value)}
                        className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:text-white"
                        placeholder="patient@example.com"
                    />
                </div>

                <div className="space-y-2">
                    <label htmlFor="date" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Date of Visit
                    </label>
                    <DatePicker
                        id="date"
                        selected={visitDate}
                        onChange={(d: Date | null) => setVisitDate(d)}
                        dateFormat="yyyy-MM-dd"
                        placeholderText="Select date"
                        required
                        className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:text-white"
                    />
                </div>

                <div className="space-y-2">
                    <label htmlFor="notes" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                        Consultation Notes
                    </label>
                    <textarea
                        id="notes"
                        required
                        rows={8}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent dark:bg-gray-700 dark:text-white"
                        placeholder="Enter detailed consultation notes..."
                    />
                </div>

                <button 
                    type="submit" 
                    disabled={loading}
                    className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-semibold py-3 px-6 rounded-lg transition-colors duration-200"
                >
                    {loading ? 'Generating Summary...' : 'Generate Summary'}
                </button>
            </form>

            {output && (
                <section className="mt-8 bg-gray-50 dark:bg-gray-800 rounded-xl shadow-lg p-8">
                    <div className="markdown-content prose prose-blue dark:prose-invert max-w-none">
                        <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]}>
                            {output}
                        </ReactMarkdown>
                    </div>

                    {!loading && (
                        <div className="mt-8 border-t border-gray-200 pt-6 dark:border-gray-700">
                            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                                        Send MediRaga email
                                    </h2>
                                    <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
                                        Review the patient draft above before sending it to {patientEmail}.
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleSendEmail}
                                    disabled={sendingEmail}
                                    className="bg-teal-600 px-5 py-3 font-semibold text-white transition-colors duration-200 hover:bg-teal-700 disabled:bg-teal-400 rounded-lg"
                                >
                                    {sendingEmail ? 'Sending Email...' : 'Send Email'}
                                </button>
                            </div>

                            {sendStatus && (
                                <p className="mt-4 rounded-lg bg-green-50 px-4 py-3 text-sm font-medium text-green-800 dark:bg-green-900/30 dark:text-green-200">
                                    {sendStatus}
                                </p>
                            )}
                            {sendError && (
                                <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:bg-red-900/30 dark:text-red-200">
                                    {sendError}
                                </p>
                            )}
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}

export default function Product() {
    return (
        <>
            <Head>
                <title>MediRaga Consultation Workspace</title>
                <meta name="description" content="Generate consultation summaries and send branded patient emails with MediRaga" />
            </Head>
            <main className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800">
                {/* User Menu in Top Right */}
                <div className="absolute top-4 right-4">
                    <UserButton showName={true} />
                </div>

                {/* Subscription Protection */}
                <Protect
                    plan="premium_subscription"
                    fallback={
                        <div className="container mx-auto px-4 py-12">
                            <header className="text-center mb-12">
                                <h1 className="text-5xl font-bold bg-gradient-to-r from-blue-600 to-indigo-600 bg-clip-text text-transparent mb-4">
                                    MediRaga Professional Plan
                                </h1>
                                <p className="text-gray-600 dark:text-gray-400 text-lg mb-8">
                                    Streamline patient consultations with AI-powered summaries and branded communications
                                </p>
                            </header>
                            <div className="max-w-4xl mx-auto">
                                <PricingTable />
                            </div>
                        </div>
                    }
                >
                    <ConsultationForm />
                </Protect>
            </main>
        </>
    );
}
