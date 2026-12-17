/* The docs page. The text is fixed; two facts on it change and are read from the chain facts: what numen's wallet
   holds and its coin line. If our server does not answer, the page says where to look and claims nothing. */
import { $, api, sealMark, coinLine, markNav } from './common.mjs';

markNav(); sealMark($('#slot'));
const s = await api('state');
if (s && s.wallet && s.wallet.balanceLamports != null) $('#bal').textContent = (s.wallet.balanceLamports / 1e9).toFixed(4) + ' SOL right now';
if (s) $('#coin').textContent = coinLine(s.coin);
