import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  markChatRead,
  muteMember,
  sendChat,
  sendTyping,
  useRoom,
  type RoomSnapshot,
  at,
  useMeId,
} from '@/lib/rooms';
import './chat.css';

const MAX = 200;

/** O texto da mensagem com as marcações @apelido destacadas (a minha com mais força). */
function withMentions(text: string, members: RoomSnapshot['members'], meId: string | undefined) {
  const names = new Map(members.map((m) => [m.username.toLowerCase(), m.id]));
  return text.split(/(@[\p{L}\p{N}_.-]+)/u).map((part, i) => {
    if (!part.startsWith('@')) return part;
    const id = names.get(part.slice(1).toLowerCase());
    if (!id) return part;
    return (
      <mark key={i} className={`ch-at${id === meId ? ' me' : ''}`}>
        {part}
      </mark>
    );
  });
}

/** "Ana está digitando…" / "Ana e Bia estão digitando…" / "Várias pessoas estão digitando…" */
function typingText(names: string[]) {
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} está digitando…`;
  if (names.length === 2) return `${names[0]} e ${names[1]} estão digitando…`;
  return 'Várias pessoas estão digitando…';
}

const time = (at: number) =>
  new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/** Conversa da sala (spec 014): mensagens, campo de texto e, para o líder, silenciar. */
export function ChatPanel({
  snapshot,
  autoFocus = false,
  colorOf,
}: {
  snapshot: RoomSnapshot;
  /** Já abre com o campo de texto pronto para digitar. */
  autoFocus?: boolean;
  /** Cor de quem escreveu (time, raposa ou cinza de espectador); sem isso as mensagens ficam sem cor. */
  colorOf?: (userId: string) => string | null;
}) {
  const me = useMeId();
  const all = useRoom((s) => s.chat);
  const silencedByMe = useRoom((s) => s.silenced);
  const messages = all.filter((m) => !silencedByMe.includes(m.userId));
  const error = useRoom((s) => s.message);
  const [text, setText] = useState('');
  const typing = useRoom((s) => s.typing);
  const [, force] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const isHost = snapshot.hostId === me;
  const open = snapshot.chat.open;
  const silenced = !!me && snapshot.chat.muted.includes(me);

  const [away, setAway] = useState(false);
  const stick = useRef(true);

  const toBottom = () => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
    stick.current = true;
    setAway(false);
  };

  // Painel à vista = mensagens lidas. Só desce sozinho se a pessoa já estava no fim (ou se a
  // mensagem é dela); senão mostra "novas mensagens" para ela não perder o que está lendo.
  const last = messages[messages.length - 1];
  useEffect(() => {
    markChatRead();
    if (stick.current || last?.userId === me) toBottom();
    else setAway(true);
  }, [messages.length]);

  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    if (stick.current) setAway(false);
  };

  // o aviso de "digitando" vence sozinho: relê o relógio a cada segundo enquanto houver alguém
  const typers = Object.entries(typing).filter(([id, until]) => id !== me && until > Date.now());
  useEffect(() => {
    if (Object.keys(typing).length === 0) return undefined;
    const i = window.setInterval(() => force((n) => n + 1), 1000);
    return () => window.clearInterval(i);
  }, [typing]);
  const typerNames = typers.map(([id]) => at(snapshot.members.find((m) => m.id === id)?.username ?? '')).filter(Boolean);

  // @: sugere quem está na sala enquanto a pessoa digita o apelido no fim do texto
  const tag = /(^|\s)@([\p{L}\p{N}_.-]*)$/u.exec(text);
  const suggestions = tag
    ? snapshot.members
        .filter((m) => m.id !== me && m.username.toLowerCase().startsWith(tag[2]!.toLowerCase()))
        .slice(0, 5)
    : [];
  const pick = (username: string) => {
    if (!tag) return;
    setText(text.slice(0, text.length - tag[2]!.length - 1) + `@${username} `);
    input.current?.focus();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (!clean || !open || silenced) return;
    sendChat(clean);
    setText('');
  };

  return (
    <div className="ch">
      <ul
        className="ch-list"
        ref={list}
        onScroll={onScroll}
        aria-live="polite"
        aria-label="Mensagens da sala"
      >
        {messages.length === 0 && <li className="ch-empty mono">NINGUÉM FALOU AINDA.</li>}
        {messages.map((m, i) => {
          if (m.userId === 'system')
            return (
              <li key={m.id} className="ch-sys mono">
                {m.text}
              </li>
            );
          const mine = m.userId === me;
          const prev = messages[i - 1];
          // Mensagens seguidas da mesma pessoa agrupam: o nome e a hora aparecem uma vez.
          const head = !prev || prev.userId !== m.userId || m.at - prev.at > 60_000;
          const muted = snapshot.chat.muted.includes(m.userId);
          const who = colorOf?.(m.userId) ?? null;
          return (
            <li
              key={m.id}
              className={`ch-msg${mine ? ' me' : ''}${head ? ' head' : ''}${who ? ' has-who' : ''}`}
              style={who ? ({ ['--who' as string]: who } as CSSProperties) : undefined}
            >
              {head && (
                <div className="ch-meta mono">
                  {who && <i className="ch-dot" style={{ background: who }} aria-hidden="true" />}
                  <b>{at(m.username)}</b>
                  <span>{time(m.at)}</span>
                  {isHost && !mine && (
                    <button
                      type="button"
                      className="ch-mute"
                      data-sfx="select"
                      onClick={() => muteMember(m.userId)}
                    >
                      {muted ? 'LIBERAR' : 'SILENCIAR'}
                    </button>
                  )}
                </div>
              )}
              <p>{withMentions(m.text, snapshot.members, me)}</p>
            </li>
          );
        })}
      </ul>
      {away && (
        <button type="button" className="ch-new mono" data-sfx="select" onClick={toBottom}>
          NOVAS MENSAGENS ↓
        </button>
      )}
      {error && /chat|Calma|longa|silenci|Escreva/i.test(error) && (
        <p className="acc-failure mono" role="alert">
          {error}
        </p>
      )}
      {typerNames.length > 0 && (
        <p className="ch-typing mono" aria-live="polite" data-testid="chat-typing">
          {typingText(typerNames)}
        </p>
      )}
      {suggestions.length > 0 && (
        <ul className="ch-sug" role="listbox" aria-label="Marcar alguém" data-testid="chat-mentions">
          {suggestions.map((m) => (
            <li key={m.id}>
              <button type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(m.username)}>
                @{m.username}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className="ch-form" onSubmit={submit}>
        <input
          ref={input}
          className="ch-input"
          value={text}
          maxLength={MAX}
          onChange={(e) => {
            setText(e.target.value);
            if (e.target.value.trim()) sendTyping();
          }}
          placeholder={
            silenced
              ? 'O líder silenciou você'
              : open
                ? 'Escreva uma mensagem'
                : 'Chat fechado agora'
          }
          disabled={!open || silenced}
          aria-label="Mensagem"
          autoComplete="off"
          enterKeyHint="send"
          autoFocus={autoFocus}
        />
        {text.length > MAX - 40 && <span className="ch-count mono">{MAX - text.length}</span>}
        <button
          type="submit"
          className="ch-send"
          data-sfx="send"
          disabled={!open || silenced || !text.trim()}
        >
          Enviar
        </button>
      </form>
    </div>
  );
}
