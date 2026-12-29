import { Link } from 'react-router';
import { LogoMark } from '../components/ui/Logo';

export function NotFoundPage({ message = 'This page wandered off the board.' }: { message?: string }) {
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div>
        <LogoMark size={44} className="mx-auto" />
        <h1 className="mt-5 font-display text-2xl font-bold">Not found</h1>
        <p className="mt-1 text-sm text-muted">{message}</p>
        <Link to="/" className="mt-5 inline-block text-sm font-semibold text-thread-deep hover:underline">
          Back to home
        </Link>
      </div>
    </div>
  );
}
