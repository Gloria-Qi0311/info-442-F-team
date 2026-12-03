import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import MapPage from './pages/MapPage';
import Manage from './pages/Manage';
import ManageListings from './pages/ManageListings';
import ListingRequests from './pages/ListingRequests';
import ItemDetails from './pages/ItemDetails';
import BorrowRequestForm from './pages/BorrowRequestForm';
import BorrowRequestStatus from './pages/BorrowRequestStatus';
import OngoingBorrowing from './pages/OngoingBorrowing';
import ReturnComplete from './pages/ReturnComplete';
import Account from './pages/Account';
import AdminReports from './pages/AdminReports';
import PostItem from './pages/PostItem';
import ListingForm from './pages/ListingForm';
import ListingConfirmation from './pages/ListingConfirmation';
import Placeholder from './pages/Placeholder';
import DbCheck from './pages/DbCheck';
import Verification from './pages/Verification';
import PageTransition from './components/PageTransition';

const LATER = 'Coming in Milestone 2.';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <PageTransition />
        <Routes>
          <Route path="/verify" element={<Verification />} />
          <Route
            element={(
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            )}
          >
            <Route path="/" element={<Navigate to="/map" replace />} />
            <Route path="/map" element={<MapPage />} />
            <Route path="/manage" element={<Manage />} />
            <Route path="/manage/:type" element={<ManageListings />} />
            <Route path="/manage/:type/:listingId/requests" element={<ListingRequests />} />
            <Route path="/account" element={<Account />} />
            <Route path="/admin/reports" element={<AdminReports />} />
            <Route path="/post" element={<PostItem />} />
            <Route path="/post/lend" element={<ListingForm key="lend" type="lend" />} />
            <Route path="/post/sell" element={<ListingForm key="sell" type="sell" />} />
            <Route path="/post/give" element={<ListingForm key="give" type="give" />} />
            <Route path="/listings/:listingId" element={<ItemDetails />} />
            <Route path="/listings/:listingId/borrow" element={<BorrowRequestForm />} />
            <Route path="/listings/:listingId/borrow/status" element={<BorrowRequestStatus />} />
            <Route path="/listings/:listingId/confirmation" element={<ListingConfirmation />} />
            <Route path="/transactions/:role/:requestId" element={<OngoingBorrowing />} />
            <Route path="/transactions/:role/:requestId/complete" element={<ReturnComplete />} />
            <Route path="/transactions/:role/:requestId/:action" element={<OngoingBorrowing />} />
            {/* Issue #99: developer tool, only registered in local dev builds */}
            {import.meta.env.DEV && <Route path="/dev/db-check" element={<DbCheck />} />}
          </Route>
          <Route path="*" element={<Navigate to="/map" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
