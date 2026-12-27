import { SignInPanel } from '../sign-in-panel';

/**
 * What /admin shows to anyone who is not a signed-in admin: a sign-in prompt and nothing else.
 * No data is queried or rendered. After signing in the page refreshes; an admin wallet then
 * sees the dashboard, any other wallet sees this prompt again. `signedInAs` is the visitor's
 * own wallet (from their session), shown so a wrong-account mix-up is obvious.
 */
export function AdminLocked({ signedInAs }: { signedInAs: string | null }) {
  return (
    <div className="py-10">
      <SignInPanel
        title="Sign in to continue"
        body={
          signedInAs
            ? `This page is restricted, and you're signed in as ${signedInAs.slice(0, 4)}…${signedInAs.slice(-4)}, which doesn't have access. Switch to an authorized wallet in your wallet app, then sign in again.`
            : 'This page is restricted. Connect an authorized Solana wallet and sign a message to prove you own it.'
        }
      />
    </div>
  );
}
