import { Loader } from '@/components/Loader';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import { BackButton } from '@/components/BackButton';
import { Field } from '@/components/Field';
import { MuteButton } from '@/components/MuteButton';
import { LoadFailed } from '@/components/LoadFailed';
import { RoomBanner } from '@/components/RoomBanner';
import { rememberPlayers } from '@/lib/recent-players';
import { WatchOffer } from '@/components/WatchOffer';
import { RoomConflictDialog } from '@/components/RoomConflictDialog';
import { NicknameDialog } from '@/components/NicknameDialog';
import { useRoomEntry } from '@/lib/my-room';
import { useAuth } from '@/lib/auth';
import { sfx } from '@/lib/sfx';
import { useOnline } from '@/lib/network';
import { useUpdateNeeded } from '@/lib/update-state';
import { clearLastGame, resumeRoom, showNotice, useMeId, useRoom, type RoomGame, type RoomSnapshot } from '@/lib/rooms';
import { RoomChatDock } from '@/components/GameChat';
import { Final } from './room/Final';
import { SpectatorRoom } from './room/SpectatorRoom';
import { Lobby } from './room/Lobby';
import { Play } from './room/Play';
import { SpectatorStage } from './room/SpectatorStage';
import { AtravessaRoomPlay } from '@/games/atravessa/AtravessaRoomPlay';
import { DesmoronaRoomPlay } from '@/games/desmorona/DesmoronaRoomPlay';
import { DesmoronaRoomFinal } from '@/games/desmorona/DesmoronaRoomFinal';
import { GpRoomPlay } from '@/games/foxgp/GpRoomPlay';
import { GpRoomFinal } from '@/games/foxgp/GpRoomFinal';
import { GpLobbyGarage } from '@/games/foxgp/GpLobbyGarage';
import { GolfRoomPlay } from '@/games/minigolf/GolfRoomPlay';
import { GolfRoomFinal } from '@/games/minigolf/GolfRoomFinal';
import { AtravessaRoomFinalPage } from '@/games/atravessa/AtravessaRoomFinalPage';
import { BolaRoomPlay } from '@/games/bola/BolaRoomPlay';
import { PingRoomPlay } from '@/games/pingpong/PingRoomPlay';
import { PingRoomFinal } from '@/games/pingpong/PingRoomFinal';
import { ImpostorSala } from '@/games/mesa/sala/ImpostorSala';
import { CounterFoxLobby } from './room/lobby/CounterFoxLobby';
import { FoxShotRoomPlay } from '@/games/foxshot/FoxShotRoomPlay';
import { FsMapGate } from '@/games/foxshot/FsMapGate';
import './account.css';
import './friends.css';
import './room.css';
import { Page } from '@/components/Page';

/**
 * O logo leva ao início sem tirar a pessoa da sala: lá em cima aparece "Você está na sala" com o
 * caminho de volta. Sair de verdade é com o botão Sair (lobby, pódio e aviso do início).
 */
function Header({ round }: { round?: string }) {
  return (
    <header className="top">
      <Link to="/" className="logo" aria-label="Ir para o início">
        no cap<span>!</span>
      </Link>
      <div className="top-actions">
        {round && (
          <div className="chip y" aria-label="Rodada">
            {round}
          </div>
        )}
        <MuteButton />
      </div>
    </header>
  );
}

/** A página de cada jogo (o Intruso é jogado a partir da Mesmíssima). */
const GAME_PAGE: Record<
  Exclude<RoomGame, 'desmorona' | 'foxgp' | 'golf' | 'bola' | 'pingpong' | 'foxshot' | 'heroarena' | 'foxcap'>,
  '/cor' | '/tempo' | '/eco' | '/atravessa'
> = {
  color: '/cor',
  time: '/tempo',
  impostor: '/cor',
  eco: '/eco',
  atravessa: '/atravessa',
} as const;

const GAME_NAME: Record<RoomGame, string> = {
  desmorona: 'Desmorona!',
  foxgp: 'Fox GP',
  golf: 'Mini Golf',
  bola: 'Fut Fox',
  pingpong: 'Ping Fox!',
  foxshot: 'Counter Fox',
  heroarena: 'Arena de Heróis',
  foxcap: 'Sala',
  color: 'Mesmíssima',
  time: 'Já Deu?',
  impostor: 'Impostor',
  eco: 'Ecooo',
  atravessa: 'Atravessa!',
};

const ENTRY_LEAD: Record<RoomGame, string> = {
  heroarena:
    'Arena de Heróis com os amigos: luta de super-heróis em terceira pessoa, até 8 pessoas na sala. Em teste: abre em /fox-cap/heroi-sala.',
  foxshot:
    'Counter Fox com os amigos: mata-mata no mapa Duna, de 2 a 10 minutos, abate vale 10 pontos e assistência 5. Até 10 jogadores na sala, com bots para completar.',
  foxcap:
    'Sala: ela nasce sem jogo. Dentro dela você convida a galera e escolhe (e troca) o jogo: Counter Fox, Fox GP, Fut Fox, Ping Fox!, Mini Golf, Atravessa!, Desmorona! e os de palavras, cores e mente.',
  bola: 'Fut Fox com os amigos: futebol de raposas com 2, 3 ou 4 times, até 15 pessoas na sala (12 jogam e o resto assiste). Você escolhe o formato e completa os times com bots dentro da sala.',
  pingpong:
    'Ping Fox! com os amigos: pingue-pongue 1 contra 1 até 11 pontos, com a raquete batendo de verdade (força, lob e efeito). Os 2 primeiros da sala jogam e o resto assiste. Até 8 pessoas.',
  foxgp:
    'Fox GP com os amigos: classificação de uma volta lançada, grid pelos tempos e corrida de 3 voltas, com DRS, vácuo e box. De 2 a 12 raposas; o líder escolhe a física (Arcade ou Realista).',
  golf: 'Mini Golf com os amigos: todos jogam o mesmo buraco ao mesmo tempo, as bolas se empurram e vence quem fizer menos tacadas. De 2 a 8 pessoas.',
  desmorona:
    'Desmorona! com os amigos: todo mundo cai do céu, o chão some a cada passo e vence o último de pé. De 2 a 8 pessoas.',
  eco: 'Jogue o Ecooo com amigos: Corrida (todo mundo repete a mesma sequência e quem errar sai) ou Siga o Líder (um cria, os outros repetem). Você escolhe dentro da sala.',
  color: 'Jogue Mesmíssima com amigos, todo mundo na mesma rodada ao mesmo tempo.',
  time: 'Jogue Já Deu? com amigos: o mesmo alvo para todos, cada um conta de cabeça.',
  impostor:
    'Impostor com a galera, cada um no seu celular: uma palavra secreta, dicas, debate e voto secreto. De 3 a 15 pessoas.',
  atravessa:
    'Atravesse com os amigos no mesmo mapa, cada um com a sua cor: Checkpoint (corrida até o fim, voltando ao último checkpoint ao morrer) ou Infinito (vale a soma dos metros das rodadas). Até 8 pessoas.',
};

function Entry({
  initialCode,
  game,
  entry,
}: {
  initialCode?: string;
  game: RoomGame;
  entry: ReturnType<typeof useRoomEntry>;
}) {
  const [code, setCode] = useState(initialCode ?? '');
  const message = useRoom((s) => s.message);
  const messageCode = useRoom((s) => s.messageCode);

  const join = (e: FormEvent) => {
    e.preventDefault();
    void entry.join(code);
  };

  return (
    <section className="screen rm">
      <BackButton
        to={
          game === 'time'
            ? '/tempo'
            : game === 'eco'
              ? '/eco'
              : game === 'atravessa' || game === 'desmorona' || game === 'foxgp' || game === 'golf' || game === 'bola' || game === 'pingpong' || game === 'foxshot' || game === 'foxcap'
                ? '/'
                : '/cor'
        }
        label="Voltar ao jogo"
      />
      <h1>Sala</h1>
      <RoomBanner />
      <p className="lead">{ENTRY_LEAD[game]}</p>
      {(entry.error || message) && (
        <p className="acc-failure mono" role="alert">
          {entry.error || message}
        </p>
      )}
      <WatchOffer error={entry.error || message} errorCode={entry.error ? entry.errorCode : messageCode || undefined} code={code || initialCode || ''} busy={entry.busy} onWatch={(c) => void entry.watch(c)} />
      <div className="rm-choices">
        <section className="rm-choice">
          <h2>Criar uma sala</h2>
          <p className="mono">Você é o líder: escolhe as regras, convida a galera e começa.</p>
          <button
            type="button"
            className="btn alt"
            disabled={entry.busy}
            onClick={() => void entry.create(game)}
          >
            {entry.busy ? 'Criando...' : `Criar sala de ${GAME_NAME[game]}`}
          </button>
        </section>
        <form className="rm-choice rm-join" onSubmit={join} noValidate>
          <h2>Entrar com código</h2>
          <p className="mono">
            Peça ao líder o código de 4 letras (ou abra o link que ele mandou).
          </p>
          <Field
            label="Código da sala"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              entry.clearError();
            }}
            maxLength={4}
            autoCapitalize="characters"
            autoCorrect="off"
            autoComplete="off"
            hint="4 letras, como ABCD"
          />
          <button type="submit" className="btn ghost" disabled={entry.busy}>
            {entry.busy ? 'Entrando...' : initialCode && entry.error ? 'Tentar de novo' : 'Entrar'}
          </button>
        </form>
      </div>
    </section>
  );
}

/** `/sala` e `/sala/ABCD`: entra pelo código do link, ou mostra a sala em que você já está. */
/** `/sala` e `/sala/ABCD`: entra pelo código do link, ou mostra a sala em que você já está. */
/** Telas cheias sem chat próprio (placar final, Mini Golf): ganham o botão da sala, com Chat e Pessoas. */
function withDock(screen: ReactNode, snapshot: RoomSnapshot) {
  return (
    <>
      {screen}
      <RoomChatDock snapshot={snapshot} />
    </>
  );
}

export function RoomPage(props: { code?: string; game?: RoomGame }) {
  return <RoomPageInner {...props} />;
}

function RoomPageInner({ code, game = 'color' }: { code?: string; game?: RoomGame }) {
  const online = useOnline();
  const { status: authStatus } = useAuth();
  const { status, snapshot, lastGame, message } = useRoom();
  // no fim da partida, quem jogou comigo vai para "Jogaram com você" (só neste aparelho)
  const finalCode = snapshot?.phase === 'final' ? snapshot.code : null;
  useEffect(() => {
    if (finalCode && snapshot) rememberPlayers(snapshot);
    // uma vez por sala que chegou ao fim
  }, [finalCode]);
  const meId = useMeId();
  const navigate = useNavigate();
  // com código no endereço a entrada automática já continua depois de atualizar; sem código, retoma o que a pessoa pediu
  const entry = useRoomEntry({ resume: !code });
  const [resuming, setResuming] = useState(true);
  const autoJoined = useRef(false);
  /** A entrada automática pelo link já foi tentada (até lá a tela mostra só o carregando, sem piscar a entrada). */
  const [autoTried, setAutoTried] = useState(false);
  const updateNeeded = useUpdateNeeded((s) => s.needed);
  const inRoom = !!snapshot;

  // Saiu da sala (por conta própria): volta para a página do jogo dela, na aba de amigos.
  // Se houve um aviso (expulso, sala encerrada), ele aparece na tela de destino.
  useEffect(() => {
    if (snapshot || !lastGame) return;
    if (status !== 'closed' && status !== 'idle') return;
    clearLastGame();
    // o motivo (sala encerrada, removido...) vira um aviso na tela para onde a pessoa volta, não uma tela de entrada de sala
    if (message) {
      showNotice(message);
      useRoom.setState({ message: '' });
    }
    // o Counter Fox volta para o menu dele (só sai do Counter Fox quem clica em "Sair do Counter Fox")
    if (lastGame === 'foxshot') void navigate({ to: '/fox-cap/counter-fox' });
    // os jogos do Fox Cap! (Fut Fox, Desmorona!, Atravessa!) voltam para a tela do Fox Cap!
    else if (lastGame === 'desmorona' || lastGame === 'foxgp' || lastGame === 'bola' || lastGame === 'pingpong' || lastGame === 'atravessa')
      // cada jogo volta para a tela própria dele (só sai do jogo quem clica em "Sair do ..." nessa tela)
      void navigate({ to: '/fox-cap', search: { jogo: lastGame } });
    else if (lastGame === 'golf') void navigate({ to: '/minigolf' });
    // o Impostor volta para a casa do Social Table Games (só sai do jogo quem clica em "Sair" lá)
    else if (lastGame === 'impostor') void navigate({ to: '/mesa' });
    else if (lastGame === 'foxcap') void navigate({ to: '/' });
    // a Arena de Heróis está em teste: volta para a página de sala dela
    else if (lastGame === 'heroarena') void navigate({ to: '/fox-cap/heroi-sala' });
    else void navigate({ to: GAME_PAGE[lastGame], search: { aba: 'friends' } });
  }, [snapshot, lastGame, message, status, navigate]);
  // Dentro da sala o endereço é sempre o link dela (/sala/ABCD), para copiar do navegador e mandar.
  useEffect(() => {
    if (snapshot && !code)
      void navigate({ to: '/sala/$code', params: { code: snapshot.code }, replace: true });
  }, [snapshot, code, navigate]);
  useEffect(() => {
    if (inRoom) sfx.roomJoin();
  }, [inRoom]);
  // Quem já esteve na sala (ou está entrando) não é "recém-chegado pelo link": ao sair, a tela não pode puxá-lo de volta.
  useEffect(() => {
    if (snapshot || status === 'connecting' || status === 'connected' || status === 'reconnecting')
      autoJoined.current = true;
  }, [snapshot, status]);

  useEffect(() => {
    let alive = true;
    void resumeRoom().finally(() => alive && setResuming(false));
    return () => {
      alive = false;
    };
  }, []);

  // Link ou convite (/sala/ABCD): entra direto, sem digitar o código. Uma tentativa automática;
  // se falhar, a tela mostra o motivo e o botão "Tentar de novo".
  useEffect(() => {
    // com versão nova esperando, o aviso de atualizar vem antes de entrar (o link continua valendo depois)
    if (!code || resuming || snapshot || autoJoined.current || updateNeeded) return;
    // já conectada (acabou de entrar e o primeiro estado ainda não chegou): não entra de novo
    if (status === 'connecting' || status === 'reconnecting' || status === 'connected') return;
    autoJoined.current = true;
    setAutoTried(true);
    void entry.join(code);
  }, [code, resuming, snapshot, status, entry, updateNeeded]);

  // Um carregando só: conectando, entrando, ou esperando a entrada automática do link começar.
  const joining =
    !snapshot &&
    (status === 'connecting' ||
      entry.busy ||
      // esperando a entrada automática do link: só vale para quem chegou pelo link e ainda não esteve em sala nenhuma
      // (quem já esteve e a sala acabou, ou foi encerrada, não volta a ficar "entrando" para sempre)
      (!!code && !autoTried && !autoJoined.current && !entry.error && !entry.nick.open));

  // Não existe tela para criar sala ou entrar com código: sem sala (e sem link com código), o endereço /sala leva ao início.
  // Sala se cria dentro de um jogo ou em "Monte uma sala com a galera", e entra-se por link ou pelo código no início.
  const noRoomHere = !code && !snapshot && !resuming && !entry.busy && (status === 'idle' || status === 'closed');
  useEffect(() => {
    if (noRoomHere && !lastGame) void navigate({ to: '/', replace: true });
  }, [noRoomHere, lastGame, navigate]);

  if (authStatus === 'loading' || resuming || (noRoomHere && !lastGame)) {
    return (
      <Page>
        <Header />
        <Loader />
      </Page>
    );
  }

  if (!online && !snapshot) {
    return (
      <Page>
        <Header />
        <section className="screen rm">
          <LoadFailed
            what="a sala"
            offlineText="Sem internet não dá para jogar com amigos. Volte quando a conexão voltar."
          />
          <Link to="/" className="btn ghost">
            Voltar aos jogos
          </Link>
        </section>
      </Page>
    );
  }

  // Quem assiste (spec 091, item 12): o Mini Golf mostra a partida de verdade (a câmera segue quem joga); os outros jogos
  // mostram o que a sala mostra a todos (fase, tempo, placar ao vivo e pessoas), sem nada secreto.
  if (snapshot?.spectating) {
    const inPlay = snapshot.phase === 'show' || snapshot.phase === 'play';
    if (snapshot.game === 'golf' && inPlay) {
      return withDock(<GolfRoomPlay snapshot={snapshot} />, snapshot);
    }
    // as telas de partida destes jogos já sabem assistir (câmera segue quem corre/joga): quem assiste usa a cena de verdade
    // Impostor: a mesa de verdade (fichas, vez, dicas, votos), fora do lobby (que tem o botão de entrar para jogar)
    if (snapshot.game === 'impostor' && snapshot.phase !== 'lobby') return <ImpostorSala snapshot={snapshot} />;
    // jogos de rodada: a tela da rodada (a mesma dos jogadores), só para olhar
    if ((inPlay || snapshot.phase === 'reveal') && ['color', 'time', 'eco'].includes(snapshot.game)) {
      return withDock(<SpectatorStage snapshot={snapshot} />, snapshot);
    }
    if (inPlay && snapshot.game === 'foxgp') return withDock(<GpRoomPlay snapshot={snapshot} />, snapshot);
    if (inPlay && snapshot.game === 'atravessa') return withDock(<AtravessaRoomPlay snapshot={snapshot} />, snapshot);
    if (inPlay && snapshot.game === 'desmorona') return withDock(<DesmoronaRoomPlay snapshot={snapshot} />, snapshot);
    if (inPlay && snapshot.game === 'pingpong') return withDock(<PingRoomPlay snapshot={snapshot} />, snapshot);
    return withDock(<SpectatorRoom snapshot={snapshot} />, snapshot);
  }

  // O Impostor em sala (spec 088) tem tela própria, do lobby ao ranking final.
  if (snapshot?.game === 'impostor') return <ImpostorSala snapshot={snapshot} />;

  // A corrida do Atravessa! ocupa a tela toda (sem cabeçalho nem navegação).
  if (snapshot?.game === 'atravessa' && (snapshot.phase === 'show' || snapshot.phase === 'play')) {
    return <AtravessaRoomPlay snapshot={snapshot} />;
  }

  if (snapshot?.game === 'desmorona' && (snapshot.phase === 'show' || snapshot.phase === 'play')) {
    return <DesmoronaRoomPlay snapshot={snapshot} />;
  }

  if (snapshot?.game === 'foxgp' && (snapshot.phase === 'show' || snapshot.phase === 'play')) {
    return <GpRoomPlay snapshot={snapshot} />;
  }
  if (snapshot?.game === 'foxgp' && snapshot.phase === 'final') {
    return withDock(<GpRoomFinal snapshot={snapshot} />, snapshot);
  }

  if (snapshot?.game === 'golf' && (snapshot.phase === 'show' || snapshot.phase === 'play')) {
    return withDock(<GolfRoomPlay snapshot={snapshot} />, snapshot);
  }
  if (snapshot?.game === 'golf' && snapshot.phase === 'final') {
    return withDock(<GolfRoomFinal snapshot={snapshot} />, snapshot);
  }

  if (snapshot?.game === 'foxshot' && snapshot.phase === 'lobby') {
    return <CounterFoxLobby snapshot={snapshot} />;
  }
  if (snapshot?.game === 'foxshot') {
    return (
      <FsMapGate mapId={snapshot.foxshot?.pvp ? 'pvp' : snapshot.foxshot?.map}>
        <FoxShotRoomPlay snapshot={snapshot} />
      </FsMapGate>
    );
  }
  if (snapshot?.game === 'pingpong' && (snapshot.phase === 'show' || snapshot.phase === 'play')) {
    return <PingRoomPlay snapshot={snapshot} />;
  }
  if (snapshot?.game === 'pingpong' && snapshot.phase === 'final') {
    return withDock(<PingRoomFinal snapshot={snapshot} />, snapshot);
  }
  if (snapshot?.game === 'atravessa' && snapshot.phase === 'final') {
    return withDock(<AtravessaRoomFinalPage snapshot={snapshot} />, snapshot);
  }
  if (snapshot?.game === 'desmorona' && snapshot.phase === 'final') {
    return withDock(<DesmoronaRoomFinal snapshot={snapshot} />, snapshot);
  }
  if (snapshot?.game === 'bola' && (snapshot.phase === 'play' || snapshot.phase === 'final')) {
    return <BolaRoomPlay snapshot={snapshot} />;
  }

  // O fim de partida das demais salas (Mesmíssima, Já Deu?, Ecooo...) ocupa a tela toda, com o tema do jogo.
  if (snapshot?.phase === 'final') return withDock(<Final snapshot={snapshot} />, snapshot);

  return (
    <Page rail={!snapshot || snapshot.phase === 'lobby'}>
      <Header
        round={
          snapshot &&
          snapshot.game !== 'atravessa' &&
          snapshot.game !== 'desmorona' &&
          snapshot.game !== 'foxgp' &&
          snapshot.game !== 'golf' &&
          snapshot.game !== 'bola' &&
          snapshot?.round &&
          snapshot.phase !== 'lobby'
            ? `${snapshot.round.index + 1}/${snapshot.round.total}`
            : undefined
        }
      />
      {status === 'reconnecting' && (
        <p className="rm-banner mono" role="status">
          RECONECTANDO À SALA...
        </p>
      )}
      {joining && <Loader label="Entrando na sala" />}
      {!snapshot && !joining && <Entry initialCode={code} game={lastGame ?? game} entry={entry} />}
      <NicknameDialog nick={entry.nick} />
      <RoomConflictDialog
        open={!!entry.conflict}
        code={entry.conflict?.code ?? null}
        onBack={entry.backToCurrent}
        onLeave={() => void entry.leaveAndContinue()}
        onCancel={entry.dismissConflict}
      />
      {snapshot?.phase === 'lobby' && <Lobby snapshot={snapshot} />}
      {snapshot?.phase === 'lobby' && snapshot.game === 'foxgp' && <GpLobbyGarage snapshot={snapshot} me={meId} />}
      {snapshot &&
        [
          'create',
          'show',
          'pick',
          'play',
          'vote',
          'reveal',
          'intro',
          'micro',
          'ranking',
          'tutorial',
          'big',
        ].includes(snapshot.phase) && <Play snapshot={snapshot} />}
      {/* no lobby o chat é a aba Chat; o botão flutuante só existe durante a partida (spec 091, P2) */}
      {snapshot && snapshot.phase !== 'lobby' && <RoomChatDock snapshot={snapshot} />}
    </Page>
  );
}

const searchRoute = getRouteApi('/sala');

/** `/sala?jogo=time`: a entrada já sabe de qual jogo é a sala a criar. */
export function RoomEntryPage() {
  const { jogo } = searchRoute.useSearch();
  return <RoomPage game={jogo} />;
}

const codeRoute = getRouteApi('/sala/$code');

/** `/sala/ABCD`: o link de convite já traz o código. */
export function RoomCodePage() {
  const { code } = codeRoute.useParams();
  return <RoomPage code={code.toUpperCase()} />;
}
