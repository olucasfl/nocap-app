import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { BottomNav } from '@/components/BottomNav';
import type { GameTab } from '@/components/GameTabs';
import { LoadFailed } from '@/components/LoadFailed';
import { PageLoader } from '@/components/Loader';
import { NetworkStatus } from '@/components/NetworkStatus';
import { RoomToast } from '@/components/RoomToast';
import { PullToRefresh } from '@/components/PullToRefresh';
import { parseRankingsSearch, type RankingsSearch } from '@/lib/ranking';
import { GuestWelcome } from '@/components/GuestWelcome';
import { InviteBanner } from '@/components/InviteBanner';
import { PresenceBeat } from '@/components/PresenceBeat';
import { ProgressSync } from '@/components/ProgressSync';
import type { Mode } from '@/games/color/types';
import type { Mode as TimeMode } from '@/games/time/types';
import type { Mode as EcoMode } from '@/games/eco/types';
import { Friends } from '@/screens/Friends';
import { FriendProfile } from '@/screens/FriendProfile';
import { RematchCallPopup } from '@/components/final/RematchCallPopup';
import { Hub } from '@/screens/Hub';
import { Login } from '@/screens/Login';
import { Profile } from '@/screens/Profile';
import { Rankings } from '@/screens/Rankings';
import { Register } from '@/screens/Register';

const rootRoute = createRootRoute({
  component: () => (
    <>
      <NetworkStatus />
      <Outlet />
      <InviteBanner />
      <RematchCallPopup />
      <PresenceBeat />
      <ProgressSync />
      <GuestWelcome />
      <RoomToast />
    </>
  ),
});

// Telas com a barra de navegação inferior. O jogo fica fora dela (tela cheia).
const tabsRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'tabs',
  component: () => (
    <div className="app tabs-app">
      <PullToRefresh />
      <Outlet />
      <BottomNav />
    </div>
  ),
});

const hubRoute = createRoute({ getParentRoute: () => tabsRoute, path: '/', component: Hub });
const friendsRoute = createRoute({
  getParentRoute: () => tabsRoute,
  path: '/amigos',
  component: Friends,
});
const friendProfileRoute = createRoute({
  getParentRoute: () => tabsRoute,
  path: '/amigos/$username',
  component: FriendProfile,
});
const rankingsRoute = createRoute({
  getParentRoute: () => tabsRoute,
  path: '/ranking',
  validateSearch: (search: Record<string, unknown>): RankingsSearch => parseRankingsSearch(search),
  component: Rankings,
});
const profileRoute = createRoute({
  getParentRoute: () => tabsRoute,
  path: '/perfil',
  component: Profile,
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/entrar',
  component: Login,
});
const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/criar-conta',
  component: Register,
});

const roomRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sala',
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    jogo?:
      | 'color'
      | 'time'
      | 'impostor'
      | 'eco'
      | 'atravessa'
      | 'desmorona'
      | 'foxgp'
      | 'bola'
      | 'pingpong'
      | 'foxcap';
  } =>
    search.jogo === 'color' ||
    search.jogo === 'time' ||
    search.jogo === 'impostor' ||
    search.jogo === 'eco' ||
    search.jogo === 'atravessa' ||
    search.jogo === 'desmorona' ||
    search.jogo === 'foxgp' ||
    search.jogo === 'pingpong' ||
    search.jogo === 'bola' ||
    search.jogo === 'foxcap'
      ? { jogo: search.jogo }
      : {},
  component: lazyRouteComponent(() => import('@/screens/Room'), 'RoomEntryPage'),
});
const roomCodeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sala/$code',
  component: lazyRouteComponent(() => import('@/screens/Room'), 'RoomCodePage'),
});

/** `/cor?aba=friends&modo=survival`: abre o jogo direto numa aba. O ranking tem a própria página (`/ranking`). */
interface GameSearch<M> {
  modo?: M;
  aba?: GameTab;
}
const TABS: GameTab[] = ['modes', 'friends'];

function gameSearch<M extends string>(search: Record<string, unknown>, modes: M[]): GameSearch<M> {
  const out: GameSearch<M> = {};
  const modo = modes.find((m) => m === search.modo);
  const aba = TABS.find((t) => t === search.aba);
  if (modo) out.modo = modo;
  if (aba) out.aba = aba;
  return out;
}

const MODES: Mode[] = ['classic', 'flash', 'quick', 'blind', 'survival', 'daily'];
const TIME_MODES: TimeMode[] = ['classic', 'quick', 'strict', 'sequence', 'survival', 'daily'];

const colorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/cor',
  validateSearch: (search: Record<string, unknown>): GameSearch<Mode> => gameSearch(search, MODES),
  // Cada jogo é carregado sob demanda (meta: JS inicial leve).
  component: lazyRouteComponent(() => import('@/games/color/ColorPage'), 'ColorPage'),
});

const ECO_MODES: EcoMode[] = ['classic', 'escalada', 'velocidade', 'reverso', 'batida', 'daily'];

const ecoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/eco',
  validateSearch: (search: Record<string, unknown>): GameSearch<EcoMode> =>
    gameSearch(search, ECO_MODES),
  component: lazyRouteComponent(() => import('@/games/eco/EcoPage'), 'EcoPage'),
});

const atravessaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/atravessa',
  validateSearch: (search: Record<string, unknown>): { treino?: 1 } =>
    search.treino === 1 || search.treino === '1' ? { treino: 1 } : {},
  // a tela antiga do jogo não existe mais: tudo começa no Fox Cap! (só a partida offline vem direto, com ?treino=1)
  beforeLoad: ({ search }) => {
    if (!search.treino) throw redirect({ to: '/fox-cap', search: { jogo: 'atravessa' } });
  },
  component: lazyRouteComponent(() => import('@/games/atravessa/AtravessaPage'), 'AtravessaPage'),
});

const foxCapRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fox-cap',
  // `jogo` abre a tela própria daquele jogo (o "hub"); `tela=amigos` já abre o "Jogar com amigos" dele
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    aba?: 'amigos';
    jogo?: 'atravessa' | 'bola' | 'pingpong' | 'desmorona' | 'foxgp';
    tela?: 'amigos';
  } => ({
    ...(search.aba === 'amigos' ? { aba: 'amigos' as const } : {}),
    ...(search.jogo === 'atravessa' ||
    search.jogo === 'bola' ||
    search.jogo === 'pingpong' ||
    search.jogo === 'desmorona' ||
    search.jogo === 'foxgp'
      ? { jogo: search.jogo }
      : {}),
    ...(search.tela === 'amigos' ? { tela: 'amigos' as const } : {}),
  }),
  // a lista antiga do Fox Cap! não existe mais: sem jogo escolhido, o caminho é a tela inicial
  beforeLoad: ({ search }) => {
    if (!search.jogo) throw redirect({ to: '/' });
  },
  component: lazyRouteComponent(() => import('@/games/desmorona/FoxCapPage'), 'FoxCapPage'),
});

// os endereços das telas antigas do Desmorona! e do Fut Fox levam ao Fox Cap! (links e favoritos antigos continuam valendo)
const desmoronaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fox-cap/desmorona',
  beforeLoad: () => {
    throw redirect({ to: '/fox-cap', search: { jogo: 'desmorona' } });
  },
});

const bolaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fox-cap/bola',
  beforeLoad: () => {
    throw redirect({ to: '/fox-cap', search: { jogo: 'bola' } });
  },
});

// o mapa de teste antigo virou o Mapa de Treino, que se abre pelo menu do Counter Fox
const foxShotTestRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fox-cap/fox-shot-teste',
  beforeLoad: () => {
    throw redirect({ to: '/fox-cap/counter-fox' });
  },
});

const foxGpItemsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fox-cap/foxgp-itens',
  component: lazyRouteComponent(() => import('@/games/foxgp/GpItemsPreview'), 'GpItemsPreview'),
});

const heroArenaTestRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fox-cap/heroi-teste',
  component: lazyRouteComponent(() => import('@/games/heroarena/HeroArenaTestPage'), 'HeroArenaTestPage'),
});

const heroArenaTrainRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fox-cap/heroi-treino',
  component: lazyRouteComponent(() => import('@/games/heroarena/HeroTrainingPage'), 'HeroTrainingPage'),
});

const heroArenaRoomRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fox-cap/heroi-sala',
  component: lazyRouteComponent(() => import('@/games/heroarena/HeroArenaRoomPage'), 'HeroArenaRoomPage'),
});

const counterFoxRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/fox-cap/counter-fox',
  component: lazyRouteComponent(() => import('@/games/foxshot/CounterFoxPage'), 'CounterFoxPage'),
});

const miniGolfRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/minigolf',
  component: lazyRouteComponent(() => import('@/games/minigolf/MiniGolfHome'), 'MiniGolfHome'),
});
const miniGolfLevelsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/minigolf/fases',
  component: lazyRouteComponent(() => import('@/games/minigolf/MiniGolfLevels'), 'MiniGolfLevels'),
});
const miniGolfPlayRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/minigolf/jogar',
  validateSearch: (search: Record<string, unknown>): { fase?: number } => {
    const n = Number(search.fase);
    return Number.isInteger(n) && n >= 1 && n <= 40 ? { fase: n } : {};
  },
  component: lazyRouteComponent(() => import('@/games/minigolf/MiniGolfPage'), 'MiniGolfPage'),
});
const miniGolfBallRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/minigolf/bola',
  validateSearch: (search: Record<string, unknown>): { volta?: 'sala' } =>
    search.volta === 'sala' ? { volta: 'sala' } : {},
  component: lazyRouteComponent(() => import('@/games/minigolf/MiniGolfBall'), 'MiniGolfBall'),
});

const mesaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/mesa',
  component: lazyRouteComponent(() => import('@/games/mesa/MesaHome'), 'MesaHome'),
});
const mesaImpostorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/mesa/impostor',
  component: lazyRouteComponent(() => import('@/games/mesa/impostor/ImpostorGame'), 'ImpostorGame'),
});

const mesaMimicaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/mesa/mimica',
  component: lazyRouteComponent(() => import('@/games/mesa/mimica/MimicaGame'), 'MimicaGame'),
});

const nightHuntRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/nighthunt',
  component: lazyRouteComponent(() => import('@/games/nighthunt/NightHuntPage'), 'NightHuntPage'),
});

const blocksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/blocks',
  validateSearch: (search: Record<string, unknown>): GameSearch<'classic'> =>
    gameSearch(search, ['classic']),
  component: lazyRouteComponent(() => import('@/games/blocks/BlocksPage'), 'BlocksPage'),
});

const timeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tempo',
  validateSearch: (search: Record<string, unknown>): GameSearch<TimeMode> =>
    gameSearch(search, TIME_MODES),
  component: lazyRouteComponent(() => import('@/games/time/TimePage'), 'TimePage'),
});

const wordsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words',
  component: lazyRouteComponent(() => import('@/games/words/WordsPage'), 'WordsPage'),
});
const wordsClassicRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/classic',
  component: lazyRouteComponent(() => import('@/games/words/ClassicPage'), 'ClassicPage'),
});
const wordsClassicPlayRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/classic/jogar',
  validateSearch: (
    search: Record<string, unknown>,
  ): { tipo?: 'daily' | 'solo'; modo?: 'classic' | 'dueto' | 'quarteto' } => ({
    ...(search.tipo === 'daily' || search.tipo === 'solo' ? { tipo: search.tipo } : {}),
    ...(search.modo === 'classic' || search.modo === 'dueto' || search.modo === 'quarteto'
      ? { modo: search.modo }
      : {}),
  }),
  component: lazyRouteComponent(() => import('@/games/words/ClassicPlayPage'), 'ClassicPlayPage'),
});

const wordsClassicCatalogRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/classic/fases/$modo',
  component: lazyRouteComponent(() => import('@/games/words/ClassicCatalog'), 'ClassicCatalog'),
});
const wordsClassicLevelRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/classic/fase/$modo/$n',
  component: lazyRouteComponent(() => import('@/games/words/ClassicLevelPlay'), 'ClassicLevelPlay'),
});

const wordsBeeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/bee',
  component: lazyRouteComponent(() => import('@/games/words/bee/BeeCatalog'), 'BeeCatalog'),
});
const wordsBeeLevelsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/bee/fases',
  component: lazyRouteComponent(() => import('@/games/words/bee/BeeCatalog'), 'BeeLevels'),
});
const wordsBeeLevelRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/bee/fase/$n',
  component: lazyRouteComponent(() => import('@/games/words/bee/BeePlay'), 'BeePlay'),
});
const wordsConnectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/connect',
  component: lazyRouteComponent(
    () => import('@/games/words/connect/ConnectCatalog'),
    'ConnectCatalog',
  ),
});
const wordsConnectLevelsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/connect/fases',
  component: lazyRouteComponent(
    () => import('@/games/words/connect/ConnectCatalog'),
    'ConnectLevels',
  ),
});
const wordsClassicDailyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/classic/daily',
  component: lazyRouteComponent(() => import('@/games/words/ClassicPage'), 'ClassicDaily'),
});
const wordsConnectLevelRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/words/connect/fase/$n',
  component: lazyRouteComponent(() => import('@/games/words/connect/ConnectPlay'), 'ConnectPlay'),
});

const routeTree = rootRoute.addChildren([
  tabsRoute.addChildren([hubRoute, rankingsRoute, friendsRoute, friendProfileRoute, profileRoute]),
  colorRoute,
  timeRoute,
  ecoRoute,
  atravessaRoute,
  foxCapRoute,
  miniGolfRoute,
  miniGolfLevelsRoute,
  miniGolfPlayRoute,
  miniGolfBallRoute,
  mesaRoute,
  mesaImpostorRoute,
  mesaMimicaRoute,
  nightHuntRoute,
  desmoronaRoute,
  bolaRoute,
  blocksRoute,
  foxShotTestRoute,
  counterFoxRoute,
  foxGpItemsRoute,
  heroArenaTestRoute,
  heroArenaRoomRoute,
  heroArenaTrainRoute,
  wordsRoute,
  wordsClassicRoute,
  wordsClassicPlayRoute,
  wordsClassicCatalogRoute,
  wordsClassicLevelRoute,
  wordsBeeRoute,
  wordsBeeLevelsRoute,
  wordsBeeLevelRoute,
  wordsConnectRoute,
  wordsConnectLevelsRoute,
  wordsClassicDailyRoute,
  wordsConnectLevelRoute,
  loginRoute,
  registerRoute,
  roomRoute,
  roomCodeRoute,
]);

export const router = createRouter({
  routeTree,
  // Telas carregadas sob demanda (jogos, sala) mostram o carregador do NoCap enquanto chegam.
  defaultPendingComponent: () => <PageLoader />,
  defaultPendingMs: 150,
  // Tela que não carregou (ex.: o código dela não veio por falta de internet).
  defaultErrorComponent: ({ reset }) => (
    <div className="app">
      <main className="screen">
        <LoadFailed what="esta página" onRetry={() => (reset(), window.location.reload())} />
      </main>
    </div>
  ),
});

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
