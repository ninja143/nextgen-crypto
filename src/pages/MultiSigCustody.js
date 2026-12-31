// Multi-Signature Custody — vaults require threshold co-signatures
// before a custody transfer executes from the owner's wallet.

import { useEffect, useState, useCallback } from 'react';
import {
  Box,
  Card,
  CardContent,
  CardHeader,
  Button,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Alert,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  MenuItem,
  Typography
} from '@mui/material';
import axios from '../utils/axios';
import Page from '../components/Page';

const COINS = ['USDT', 'BTC', 'ETH'];

const getConfirmationTitle = (action) => {
  if (action?.type === 'create') return 'Review custody proposal';
  if (action?.type === 'approve') return 'Confirm proposal approval';
  return 'Reject custody proposal?';
};

const getConfirmationLabel = (action) => {
  if (action?.type === 'create') return 'Create proposal';
  if (action?.type === 'approve') return 'Record approval';
  return 'Reject proposal';
};

const getConfirmationDescription = (action) => {
  if (action?.type === 'create') {
    return 'This creates an immutable proposal for signer review. It does not broadcast a blockchain transaction or move funds.';
  }
  if (action?.type === 'approve') {
    return 'Your approval is recorded against this proposal. Reaching the threshold only marks it READY; this action does not execute a transaction or move funds.';
  }
  return 'This marks the proposal as rejected. Rejection is recorded and the proposal will no longer be eligible for approval.';
};

export default function MultiSigCustody() {
  const [vaults, setVaults] = useState([]);
  const [selectedVault, setSelectedVault] = useState(null);
  const [signers, setSigners] = useState([]);
  const [proposals, setProposals] = useState([]);
  const [myProposals, setMyProposals] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [pendingAction, setPendingAction] = useState(null);

  // create vault dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newThreshold, setNewThreshold] = useState(2);

  // add signer dialog
  const [signerOpen, setSignerOpen] = useState(false);
  const [newSignerId, setNewSignerId] = useState('');
  const [newSignerLabel, setNewSignerLabel] = useState('');

  // new proposal dialog
  const [proposalOpen, setProposalOpen] = useState(false);
  const [pCoin, setPCoin] = useState('USDT');
  const [pAmount, setPAmount] = useState('');
  const [pDestination, setPDestination] = useState('');
  const [pDescription, setPDescription] = useState('');

  const fetchVaults = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/multisig/vaults');
      setVaults(res.data.data || []);
    } catch {
      setVaults([]);
    }
  }, []);

  const fetchMyProposals = useCallback(async () => {
    try {
      const res = await axios.get('/api/v1/multisig/proposals');
      setMyProposals(res.data.data || []);
    } catch {
      setMyProposals([]);
    }
  }, []);

  const openVault = useCallback(async (vault) => {
    setLoading(true);
    setError(null);
    setSelectedVault(vault);
    try {
      const res = await axios.get(`/api/v1/multisig/vaults/${vault.id}`);
      setSelectedVault(res.data.data.vault);
      setSigners(res.data.data.signers || []);
      setProposals(res.data.data.proposals || []);
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to load vault');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVaults();
    fetchMyProposals();
  }, [fetchVaults, fetchMyProposals]);

  const refresh = useCallback(async () => {
    await Promise.all([fetchVaults(), fetchMyProposals()]);
    if (selectedVault) openVault(selectedVault);
  }, [fetchVaults, fetchMyProposals, selectedVault, openVault]);

  const flash = (msg) => {
    setSuccess(null);
    setError(null);
    if (msg) setSuccess(msg);
  };

  const createVault = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await axios.post('/api/v1/multisig/vaults', { name: newName, threshold: newThreshold });
      flash('Vault created');
      setCreateOpen(false);
      setNewName('');
      setNewThreshold(2);
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to create vault');
    } finally {
      setLoading(false);
    }
  };

  const addSigner = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await axios.post(`/api/v1/multisig/vaults/${selectedVault.id}/signers`, {
        userId: newSignerId,
        label: newSignerLabel
      });
      setSigners(res.data.data || []);
      flash('Signer added');
      setSignerOpen(false);
      setNewSignerId('');
      setNewSignerLabel('');
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to add signer');
    } finally {
      setLoading(false);
    }
  };

  const submitProposal = async () => {
    setLoading(true);
    try {
      await axios.post('/api/v1/multisig/proposals', {
        vaultId: selectedVault.id,
        coin: pCoin,
        amount: pAmount,
        destination: pDestination,
        description: pDescription
      });
      flash('Proposal submitted');
      setProposalOpen(false);
      setPAmount('');
      setPDestination('');
      setPDescription('');
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to create proposal');
    } finally {
      setLoading(false);
    }
  };

  const createProposal = (e) => {
    e.preventDefault();
    setPendingAction({ type: 'create' });
  };

  const signProposal = async (id) => {
    setLoading(true);
    try {
      const res = await axios.post(`/api/v1/multisig/proposals/${id}/sign`);
      flash(
        res.data.data.ready
          ? 'Threshold met — proposal is ready for Safe-compatible execution. No funds moved.'
          : 'Approval recorded'
      );
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to sign proposal');
    } finally {
      setLoading(false);
    }
  };

  const rejectProposal = async (id) => {
    setLoading(true);
    try {
      await axios.post(`/api/v1/multisig/proposals/${id}/reject`);
      flash('Proposal rejected');
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message?.error || 'Failed to reject proposal');
    } finally {
      setLoading(false);
    }
  };

  const chipColor = {
    executed: 'success',
    ready: 'info',
    pending: 'warning',
    rejected: 'error',
    canceled: 'default',
    expired: 'default'
  };
  const statusChip = (s) => <Chip size="small" label={s} color={chipColor[s] || 'default'} />;

  const proposalRow = (p, keyPrefix = '') => {
    const sigs = p.signatures || [];
    const canApprove = p.status === 'pending';
    const canReject = ['pending', 'ready'].includes(p.status);
    return (
      <TableRow key={`${keyPrefix}${p.id}`}>
        <TableCell>#{p.id}</TableCell>
        <TableCell>
          {p.coin} {Number(p.amount).toLocaleString()}
        </TableCell>
        <TableCell>{p.destination || '—'}</TableCell>
        <TableCell>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2">{sigs.length} approvals</Typography>
            {statusChip(p.status)}
          </Box>
        </TableCell>
        <TableCell>{p.executed_at ? new Date(p.executed_at).toLocaleString() : '—'}</TableCell>
        <TableCell>
          {(canApprove || canReject) && (
            <Box sx={{ display: 'flex', gap: 1 }}>
              {canApprove && (
                <Button
                  size="small"
                  variant="outlined"
                  color="warning"
                  disabled={loading}
                  onClick={() => setPendingAction({ type: 'approve', proposal: p })}
                >
                  Approve
                </Button>
              )}
              {canReject && (
                <Button
                  size="small"
                  variant="text"
                  color="error"
                  disabled={loading}
                  onClick={() => setPendingAction({ type: 'reject', proposal: p })}
                >
                  Reject
                </Button>
              )}
            </Box>
          )}
        </TableCell>
      </TableRow>
    );
  };

  return (
    <Page
      title="Multi-Sig Custody"
      subtitle="Signer approvals prepare immutable proposals for Safe-compatible execution"
    >
      <Box sx={{ mt: 4, mx: 'auto' }}>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        <Alert severity="info" sx={{ mb: 2 }}>
          Reaching the signer threshold marks a proposal as READY. This phase does not broadcast a blockchain
          transaction or move wallet funds.
        </Alert>
        {success && (
          <Alert severity="success" sx={{ mb: 2 }}>
            {success}
          </Alert>
        )}

        <Card sx={{ mb: 3 }}>
          <CardHeader
            title="Your Vaults"
            action={
              <Button variant="contained" size="small" onClick={() => setCreateOpen(true)}>
                New Vault
              </Button>
            }
          />
          <CardContent>
            {vaults.length === 0 ? (
              <Typography color="text.secondary">No vaults yet. Create one to begin.</Typography>
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell>Id</TableCell>
                      <TableCell>Name</TableCell>
                      <TableCell>Threshold</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Created</TableCell>
                      <TableCell />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {vaults.map((v) => (
                      <TableRow
                        key={v.id}
                        hover
                        sx={{ cursor: 'pointer' }}
                        onClick={() => openVault(v)}
                        selected={selectedVault?.id === v.id}
                      >
                        <TableCell>#{v.id}</TableCell>
                        <TableCell>{v.name}</TableCell>
                        <TableCell>{v.threshold}</TableCell>
                        <TableCell>{statusChip(v.status)}</TableCell>
                        <TableCell>{new Date(v.created_at).toLocaleString()}</TableCell>
                        <TableCell>
                          <Button
                            size="small"
                            onClick={(e) => {
                              e.stopPropagation();
                              openVault(v);
                            }}
                          >
                            Open
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        {selectedVault && (
          <Card sx={{ mb: 3 }}>
            <CardHeader
              title={`Vault #${selectedVault.id} — ${selectedVault.name}`}
              action={
                <Box sx={{ display: 'flex', gap: 1 }}>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => {
                      setSignerOpen(true);
                      setNewSignerId('');
                      setNewSignerLabel('');
                    }}
                  >
                    Add Signer
                  </Button>
                  <Button
                    size="small"
                    variant="contained"
                    onClick={() => {
                      setProposalOpen(true);
                      setPCoin('USDT');
                      setPAmount('');
                      setPDestination('');
                      setPDescription('');
                    }}
                  >
                    New Proposal
                  </Button>
                </Box>
              }
            />
            <CardContent>
              <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
                Signers ({signers.length}) — threshold {selectedVault.threshold}
              </Typography>
              <TableContainer sx={{ mb: 3, border: '1px solid', borderColor: 'divider' }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Signer</TableCell>
                      <TableCell>Label</TableCell>
                      <TableCell>User ID</TableCell>
                      <TableCell>Added</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {signers.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell>{s.signer_name}</TableCell>
                        <TableCell>{s.label || '—'}</TableCell>
                        <TableCell>{s.user_id}</TableCell>
                        <TableCell>{new Date(s.added_at).toLocaleString()}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>

              <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
                Proposals ({proposals.length})
              </Typography>
              {proposals.length === 0 ? (
                <Typography color="text.secondary">No proposals yet.</Typography>
              ) : (
                <TableContainer sx={{ border: '1px solid', borderColor: 'divider' }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Id</TableCell>
                        <TableCell>Amount</TableCell>
                        <TableCell>Destination</TableCell>
                        <TableCell>Status</TableCell>
                        <TableCell>Executed</TableCell>
                        <TableCell>Actions</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>{proposals.map(proposalRow)}</TableBody>
                  </Table>
                </TableContainer>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader title="Your Recent Proposals" />
          <CardContent>
            {myProposals.length === 0 ? (
              <Typography color="text.secondary">Nothing you signed or initiated yet.</Typography>
            ) : (
              <TableContainer>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell>Id</TableCell>
                      <TableCell>Amount</TableCell>
                      <TableCell>Destination</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Executed</TableCell>
                      <TableCell>Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>{myProposals.map(proposalRow)}</TableBody>
                </Table>
              </TableContainer>
            )}
          </CardContent>
        </Card>

        {/* Create vault dialog */}
        <Dialog open={createOpen} onClose={() => setCreateOpen(false)}>
          <DialogTitle>Create Vault</DialogTitle>
          <DialogContent>
            <Box
              component="form"
              onSubmit={createVault}
              sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1, minWidth: 280 }}
            >
              <TextField label="Name" value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
              <TextField
                label="Signer threshold"
                type="number"
                value={newThreshold}
                onChange={(e) => setNewThreshold(e.target.value)}
                inputProps={{ min: 1, max: 10 }}
              />
              <Typography variant="body2" color="text.secondary">
                {newThreshold} of the vault's signers must approve every proposal.
              </Typography>
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button
              type="submit"
              variant="contained"
              onClick={createVault}
              disabled={loading || newName.trim().length < 2}
            >
              Create
            </Button>
          </DialogActions>
        </Dialog>

        {/* Add signer dialog */}
        <Dialog open={signerOpen} onClose={() => setSignerOpen(false)}>
          <DialogTitle>Add Signer</DialogTitle>
          <DialogContent>
            <Box
              component="form"
              onSubmit={addSigner}
              sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1, minWidth: 280 }}
            >
              <TextField
                label="User ID"
                type="number"
                value={newSignerId}
                onChange={(e) => setNewSignerId(e.target.value)}
                autoFocus
                inputProps={{ min: 1 }}
              />
              <TextField
                label="Label (optional)"
                value={newSignerLabel}
                onChange={(e) => setNewSignerLabel(e.target.value)}
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setSignerOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" onClick={addSigner} disabled={loading || !newSignerId}>
              Add
            </Button>
          </DialogActions>
        </Dialog>

        {/* New proposal dialog */}
        <Dialog open={proposalOpen} onClose={() => setProposalOpen(false)}>
          <DialogTitle>New Custody Proposal</DialogTitle>
          <DialogContent>
            <Box
              component="form"
              onSubmit={createProposal}
              sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1, minWidth: 300 }}
            >
              <TextField select label="Coin" value={pCoin} onChange={(e) => setPCoin(e.target.value)}>
                {COINS.map((c) => (
                  <MenuItem key={c} value={c}>
                    {c}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label="Amount"
                type="number"
                value={pAmount}
                onChange={(e) => setPAmount(e.target.value)}
                inputProps={{ min: 0.00000001 }}
              />
              <TextField
                label="Destination"
                value={pDestination}
                onChange={(e) => setPDestination(e.target.value)}
                required
              />
              <TextField
                label="Description (optional)"
                value={pDescription}
                onChange={(e) => setPDescription(e.target.value)}
              />
            </Box>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setProposalOpen(false)}>Cancel</Button>
            <Button
              type="submit"
              variant="contained"
              onClick={createProposal}
              disabled={loading || !pAmount || Number(pAmount) <= 0}
            >
              Submit
            </Button>
          </DialogActions>
        </Dialog>

        <Dialog
          open={Boolean(pendingAction)}
          onClose={() => !loading && setPendingAction(null)}
          maxWidth="sm"
          fullWidth
        >
          <DialogTitle>{getConfirmationTitle(pendingAction)}</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              {getConfirmationDescription(pendingAction)}
            </Typography>
            {pendingAction?.type === 'create' && (
              <Box sx={{ display: 'grid', gap: 0.75 }}>
                <Typography variant="body2">
                  <strong>Vault:</strong> {selectedVault?.name} (#{selectedVault?.id})
                </Typography>
                <Typography variant="body2">
                  <strong>Asset:</strong> {pCoin}
                </Typography>
                <Typography variant="body2">
                  <strong>Amount:</strong> {pAmount}
                </Typography>
                <Typography variant="body2">
                  <strong>Destination:</strong> {pDestination}
                </Typography>
                {pDescription && (
                  <Typography variant="body2">
                    <strong>Description:</strong> {pDescription}
                  </Typography>
                )}
              </Box>
            )}
            {pendingAction?.proposal && (
              <Box sx={{ display: 'grid', gap: 0.75 }}>
                <Typography variant="body2">
                  <strong>Proposal:</strong> #{pendingAction.proposal.id}
                </Typography>
                <Typography variant="body2">
                  <strong>Asset:</strong> {pendingAction.proposal.coin}
                </Typography>
                <Typography variant="body2">
                  <strong>Amount:</strong> {pendingAction.proposal.amount}
                </Typography>
                <Typography variant="body2">
                  <strong>Destination:</strong> {pendingAction.proposal.destination || '—'}
                </Typography>
                <Typography variant="body2">
                  <strong>Current status:</strong> {pendingAction.proposal.status}
                </Typography>
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setPendingAction(null)} disabled={loading}>
              Cancel
            </Button>
            <Button
              variant="contained"
              color={pendingAction?.type === 'reject' ? 'error' : 'primary'}
              disabled={loading}
              onClick={async () => {
                const action = pendingAction;
                setPendingAction(null);
                if (action?.type === 'create') await submitProposal();
                if (action?.type === 'approve') await signProposal(action.proposal.id);
                if (action?.type === 'reject') await rejectProposal(action.proposal.id);
              }}
            >
              {getConfirmationLabel(pendingAction)}
            </Button>
          </DialogActions>
        </Dialog>
      </Box>
    </Page>
  );
}
