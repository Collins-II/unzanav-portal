"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { CheckCheck, Inbox as InboxIcon, Loader2, LogOut, Mail, MessageSquareText, RotateCcw, Send, Settings2, UserPlus } from "lucide-react";
import { api, errorMessage } from "@/lib/client/api";

type Mode = "staff" | "lecturer";
type Lecturer = { id: string; name: string; email: string };
type Conversation = {
  id: string;
  lecturer: Lecturer;
  subject: string;
  status: "open" | "closed";
  unread: number;
  lastMessageAt: string;
  preview: string;
};
type CampusMessage = { id: string; senderRole: "staff" | "lecturer"; authorName: string; body: string; createdAt: string };
type Thread = { conversation: Conversation; messages: CampusMessage[] };

export function LecturerInbox({ mode }: { mode: Mode }) {
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [lecturers, setLecturers] = useState<Lecturer[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [listError, setListError] = useState("");
  const [threadError, setThreadError] = useState("");
  const [notice, setNotice] = useState("");
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [composing, setComposing] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<string | null>(null);
  const threadRequest = useRef(0);

  const loadList = useCallback(async () => {
    try {
      const result = await api<{ conversations: Conversation[]; lecturers: Lecturer[] }>("/api/lecturer-messages");
      setConversations(result.conversations);
      setLecturers(result.lecturers);
      setListError("");
    } catch (error) {
      setListError(errorMessage(error));
    }
  }, []);

  const loadThread = useCallback(async (id: string, quiet = false) => {
    const requestId = ++threadRequest.current;
    try {
      const next = await api<Thread>(`/api/lecturer-messages/${id}`);
      if (requestId !== threadRequest.current || selectedRef.current !== id) return;
      setThread(next);
      setThreadError("");
      if (!quiet) requestAnimationFrame(() => bottom.current?.scrollIntoView({ block: "end" }));
    } catch (error) {
      if (requestId !== threadRequest.current || selectedRef.current !== id) return;
      setThreadError(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    let active = true;
    api<{ conversations: Conversation[]; lecturers: Lecturer[] }>("/api/lecturer-messages")
      .then((result) => {
        if (active) {
          setConversations(result.conversations);
          setLecturers(result.lecturers);
          setListError("");
        }
      })
      .catch((error: unknown) => { if (active) setListError(errorMessage(error)); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    selectedRef.current = selectedId;
    if (!selectedId) {
      threadRequest.current += 1;
      return;
    }
    const requestId = ++threadRequest.current;
    let active = true;
    api<Thread>(`/api/lecturer-messages/${selectedId}`)
      .then((result) => {
        if (!active || requestId !== threadRequest.current) return;
        setThread(result);
        setConversations((current) => current?.map((conversation) => conversation.id === selectedId ? { ...conversation, unread: 0 } : conversation) ?? null);
        setThreadError("");
        setNotice("");
        setReply("");
        requestAnimationFrame(() => bottom.current?.scrollIntoView({ block: "end" }));
      })
      .catch((error: unknown) => { if (active && requestId === threadRequest.current) setThreadError(errorMessage(error)); });
    return () => { active = false; };
  }, [selectedId]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void loadList();
      if (selectedId) void loadThread(selectedId, true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [loadList, loadThread, selectedId]);

  const currentThread = thread?.conversation.id === selectedId ? thread : null;

  async function sendReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentThread || !reply.trim()) return;
    setSending(true);
    setNotice("");
    try {
      threadRequest.current += 1;
      const message = await api<CampusMessage>(`/api/lecturer-messages/${currentThread.conversation.id}/messages`, { body: { body: reply.trim() } });
      setThread({ ...currentThread, messages: [...currentThread.messages, message], conversation: { ...currentThread.conversation, status: "open", preview: message.body, lastMessageAt: message.createdAt } });
      setReply("");
      setNotice("Message sent.");
      requestAnimationFrame(() => bottom.current?.scrollIntoView({ block: "end" }));
      await loadList();
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setSending(false);
    }
  }

  async function startConversation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setSending(true);
    setNotice("");
    try {
      const conversation = await api<Conversation>("/api/lecturer-messages", {
        body: { lecturerId: mode === "staff" ? values.get("lecturerId") : undefined, subject: values.get("subject"), body: values.get("body") },
      });
      form.reset();
      setComposing(false);
      await loadList();
      setSelectedId(conversation.id);
    } catch (error) {
      setNotice(errorMessage(error));
    } finally {
      setSending(false);
    }
  }

  async function changeStatus() {
    if (!currentThread) return;
    const status = currentThread.conversation.status === "open" ? "closed" : "open";
    try {
      await api(`/api/lecturer-messages/${currentThread.conversation.id}`, { method: "PATCH", body: { status } });
      setThread({ ...currentThread, conversation: { ...currentThread.conversation, status } });
      await loadList();
    } catch (error) {
      setNotice(errorMessage(error));
    }
  }

  const heading = mode === "staff" ? "Lecturer messages" : "Lecturer inbox";
  const rows = conversations ?? [];

  return (
    <div className="portal-content">
      <div className="page-heading">
        <div><div className="eyebrow">UNIVERSITY OF ZAMBIA</div><h1>{heading}</h1><p>{mode === "staff" ? "Private in-app conversations between campus staff and lecturers." : "Private messages from university campus staff."}</p></div>
        <div className="heading-actions">
          {mode === "lecturer" && <>
            <Link className="secondary-button" href="/lecturer/settings"><Settings2 size={15} />Account settings</Link>
            <button className="secondary-button" onClick={() => void signOut({ callbackUrl: "/login" })}><LogOut size={15} />Sign out</button>
          </>}
          <button className="primary-button" onClick={() => { setSelectedId(null); setThread(null); setComposing(true); }}><UserPlus size={15} />{mode === "staff" ? "Message a lecturer" : "New message"}</button>
        </div>
      </div>
      {notice && <div className="campus-notice" role="status">{notice}</div>}
      <div className={`inbox ${selectedId ? "has-selection" : ""}`}>
        <section className="dealer-panel inbox-list">
          <div className="inbox-tabs"><span>{mode === "staff" ? "ALL LECTURERS" : "YOUR CONVERSATIONS"}</span><small>{rows.length}</small></div>
          {listError && <div className="form-error" role="alert">{listError}</div>}
          {composing && <form className="inline-form" onSubmit={startConversation}>
            {mode === "staff" && <label className="form-field"><span>Lecturer</span><select name="lecturerId" required defaultValue=""><option value="" disabled>Select lecturer</option>{lecturers.map((lecturer) => <option key={lecturer.id} value={lecturer.id}>{lecturer.name} · {lecturer.email}</option>)}</select></label>}
            <label className="form-field"><span>Subject</span><input name="subject" required minLength={3} maxLength={120} /></label>
            <label className="form-field"><span>Message</span><textarea name="body" required maxLength={4000} rows={4} /></label>
            {notice && <div className="form-error" role="alert">{notice}</div>}
            <div className="dialog-actions"><button type="button" className="secondary-button" disabled={sending} onClick={() => { setComposing(false); setNotice(""); }}>Cancel</button><button className="primary-button" disabled={sending || (mode === "staff" && !lecturers.length)}>{sending ? <Loader2 size={15} className="spin" /> : <Send size={15} />}Send message</button></div>
            {mode === "staff" && !lecturers.length && <p className="campus-info">Add an active lecturer account in University settings before starting a conversation.</p>}
          </form>}
          {!conversations && !listError && <p className="muted-line"><Loader2 size={14} className="spin" /> Loading messages…</p>}
          <ul>{rows.map((conversation) => (
            <li key={conversation.id}>
              <button className={`inbox-item ${conversation.id === selectedId ? "selected" : ""} ${conversation.unread ? "unread" : ""}`} onClick={() => { setComposing(false); setThread(null); setThreadError(""); setSelectedId(conversation.id); }}>
                <span className="person-avatar">{initials(mode === "staff" ? conversation.lecturer.name : "Campus staff")}</span>
                <span className="inbox-item-body">
                  <span className="inbox-item-top"><strong>{mode === "staff" ? conversation.lecturer.name : conversation.subject}</strong><small>{formatDate(conversation.lastMessageAt)}</small></span>
                  {mode === "staff" && <span className="inbox-subject">{conversation.subject}</span>}
                  <small className="inbox-preview">{conversation.preview}</small>
                </span>
                {conversation.unread > 0 && <b className="unread-count">{conversation.unread}</b>}
              </button>
            </li>
          ))}</ul>
          {conversations && !rows.length && !composing && <div className="empty-state"><InboxIcon size={27} /><h3>No messages yet</h3><p>{mode === "staff" ? "Start a private conversation with an active lecturer." : "Messages from campus staff will appear here."}</p></div>}
        </section>

        <section className="dealer-panel inbox-thread">
          {!selectedId && !composing && <div className="empty-state"><Mail size={27} /><h3>Select a conversation</h3><p>Messages are visible only to the lecturer and campus staff.</p></div>}
          {selectedId && threadError && <div className="form-error" role="alert">{threadError}</div>}
          {selectedId && !currentThread && !threadError && <p className="muted-line"><Loader2 size={14} className="spin" /> Loading conversation…</p>}
          {currentThread && <div className="campus-thread">
            <header className="thread-header">
              <div><h2>{currentThread.conversation.subject}</h2><p>{mode === "staff" ? `${currentThread.conversation.lecturer.name} · ${currentThread.conversation.lecturer.email}` : "Campus staff"}</p></div>
              {mode === "staff" && <button className="secondary-button" onClick={() => void changeStatus()}>{currentThread.conversation.status === "open" ? <CheckCheck size={15} /> : <RotateCcw size={15} />}{currentThread.conversation.status === "open" ? "Close" : "Reopen"}</button>}
            </header>
            <div className="thread-messages">
              {currentThread.messages.map((message) => <div key={message.id} className={`bubble ${message.senderRole === mode ? "staff" : "customer"}`}>
                <div className="bubble-meta"><strong>{message.authorName}</strong><small>{new Date(message.createdAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</small></div>
                <p>{message.body}</p>
              </div>)}
              <div ref={bottom} />
            </div>
            <form className="thread-reply" onSubmit={sendReply}>
              <textarea aria-label="Write a reply" placeholder="Write a message…" rows={3} maxLength={4000} value={reply} onChange={(event) => setReply(event.target.value)} />
              <div className="thread-reply-actions"><small>{notice || "Messages are sent securely inside the university app."}</small><button className="primary-button" disabled={sending || !reply.trim()}>{sending ? <Loader2 size={15} className="spin" /> : <MessageSquareText size={15} />}Send</button></div>
            </form>
          </div>}
        </section>
      </div>
    </div>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "U";
}

function formatDate(value: string) {
  const date = new Date(value);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
