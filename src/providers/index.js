// Registro de provedores (lojas).
//
// Interface de um provedor:
//   id, name, storeUrl, loginUrl
//   claimSupport: 'auto' | 'experimental'
//   listFreeGames(settings)        -> Promise<Game[]>
//   checkSession(settings)         -> Promise<{ session: 'logged_in'|'logged_out'|'unknown', error? }>
//   checkOwnership(games, settings)-> Promise<{ session, error? }>  (preenche game.owned)
//   claim(game)                    -> Promise<{ result, message?, code? }>
//
// Resultados de claim: claimed | already_owned | login_required | captcha |
//                      manual | not_free | unverified | error

import { epicProvider } from './epic.js';
import { gogProvider } from './gog.js';
import { amazonProvider } from './amazon.js';
import { steamProvider } from './steam.js';

export const providers = [epicProvider, gogProvider, amazonProvider, steamProvider];

export function getProvider(id) {
  return providers.find((p) => p.id === id);
}
