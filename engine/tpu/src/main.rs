//! mn-tpu: reads signed Solana transactions from stdin, one base64 line each, and hands them straight to the
//! current and next leaders' TPU over QUIC (the way validators and the solana CLI send), so no RPC send limit applies.
//! It answers nothing per transaction: the uploader learns what landed from getSignatureStatuses, as it always has.
//! Every 5 seconds it prints one line of JSON with what it did. It stops when stdin closes.
//!
//!   mn-tpu <rpc url for slots and leaders> [fanout]
//!
//! The RPC is asked for the slot about once a second, the leader schedule every few minutes and the nodes' QUIC
//! addresses every ten minutes, so it costs very few requests.
use {
    async_trait::async_trait,
    base64::Engine,
    solana_commitment_config::CommitmentConfig,
    solana_rpc_client::nonblocking::rpc_client::RpcClient,
    solana_tpu_client_next::{leader_updater::LeaderUpdater, ClientBuilder, SendTransactionStats},
    std::{
        collections::HashMap,
        net::{SocketAddr, UdpSocket},
        num::NonZeroUsize,
        sync::{atomic::Ordering, Arc, RwLock},
        time::{Duration, Instant},
    },
    tokio::io::{AsyncBufReadExt, BufReader},
    tokio_util::sync::CancellationToken,
};

const SLOT_MS: u64 = 400;
const LEADER_SLOTS: u64 = 4;

#[derive(Default)]
struct Board {
    slot: u64,
    at: Option<Instant>,
    sched_start: u64,
    sched: Vec<String>,
    tpu: HashMap<String, SocketAddr>,
}

struct Leaders {
    board: Arc<RwLock<Board>>,
    cancel: CancellationToken,
}

#[async_trait]
impl LeaderUpdater for Leaders {
    fn next_leaders(&mut self, lookahead: usize) -> Vec<SocketAddr> {
        let b = self.board.read().unwrap();
        let Some(at) = b.at else { return vec![] };
        let est = b.slot + at.elapsed().as_millis() as u64 / SLOT_MS;
        let mut out: Vec<SocketAddr> = Vec::new();
        let mut slot = est;
        let end = b.sched_start + b.sched.len() as u64;
        while out.len() < lookahead && slot < end {
            if slot >= b.sched_start {
                if let Some(a) = b.tpu.get(&b.sched[(slot - b.sched_start) as usize]) {
                    if !out.contains(a) {
                        out.push(*a);
                    }
                }
            }
            slot = (slot / LEADER_SLOTS + 1) * LEADER_SLOTS;
        }
        out
    }
    async fn stop(&mut self) {
        self.cancel.cancel();
    }
}

async fn keep_board(rpc: RpcClient, board: Arc<RwLock<Board>>, cancel: CancellationToken) {
    let mut nodes_at: Option<Instant> = None;
    let mut sched_to: u64 = 0;
    while !cancel.is_cancelled() {
        match rpc.get_slot_with_commitment(CommitmentConfig::processed()).await {
            Ok(s) => {
                let mut w = board.write().unwrap();
                w.slot = s;
                w.at = Some(Instant::now());
            }
            Err(e) => eprintln!("slot: {e}"),
        }
        if nodes_at.map_or(true, |t| t.elapsed() > Duration::from_secs(600)) {
            match rpc.get_cluster_nodes().await {
                Ok(nodes) => {
                    let map: HashMap<String, SocketAddr> = nodes.into_iter().filter_map(|n| n.tpu_quic.map(|a| (n.pubkey, a))).collect();
                    eprintln!("nodes with a QUIC address: {}", map.len());
                    board.write().unwrap().tpu = map;
                    nodes_at = Some(Instant::now());
                }
                Err(e) => eprintln!("nodes: {e}"),
            }
        }
        let slot = board.read().unwrap().slot;
        if slot > 0 && sched_to < slot + 400 {
            match rpc.get_slot_leaders(slot, 2000).await {
                Ok(l) => {
                    let mut w = board.write().unwrap();
                    w.sched_start = slot;
                    w.sched = l.iter().map(|p| p.to_string()).collect();
                    sched_to = slot + 2000;
                }
                Err(e) => eprintln!("leaders: {e}"),
            }
        }
        tokio::time::sleep(Duration::from_millis(1000)).await;
    }
}

fn total_errors(v: &SendTransactionStats) -> u64 {
    [
        &v.connect_error_cids_exhausted, &v.connect_error_invalid_remote_address, &v.connect_error_other,
        &v.connection_error_application_closed, &v.connection_error_cids_exhausted, &v.connection_error_connection_closed,
        &v.connection_error_locally_closed, &v.connection_error_reset, &v.connection_error_timed_out,
        &v.connection_error_transport_error, &v.connection_error_version_mismatch, &v.write_error_closed_stream,
        &v.write_error_connection_lost, &v.write_error_stopped, &v.write_error_zero_rtt_rejected,
    ]
    .iter()
    .map(|a| a.load(Ordering::Relaxed))
    .sum()
}

#[tokio::main(flavor = "multi_thread", worker_threads = 4)]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    let url = args.get(1).cloned().unwrap_or_else(|| "https://api.mainnet-beta.solana.com".into());
    let fanout: usize = args.get(2).and_then(|s| s.parse().ok()).unwrap_or(2);
    let cancel = CancellationToken::new();
    let board = Arc::new(RwLock::new(Board::default()));
    tokio::spawn(keep_board(RpcClient::new(url), board.clone(), cancel.clone()));
    for _ in 0..100 {
        if !board.read().unwrap().sched.is_empty() && !board.read().unwrap().tpu.is_empty() { break; }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    let socket = UdpSocket::bind("0.0.0.0:0").expect("udp socket");
    let (sender, client) = ClientBuilder::new(Box::new(Leaders { board: board.clone(), cancel: cancel.clone() }))
        .bind_socket(socket)
        .leader_send_fanout(fanout)
        .max_cache_size(NonZeroUsize::new(128).unwrap())
        .cancel_token(cancel.clone())
        .metric_reporter(|stats: Arc<SendTransactionStats>, cancel: CancellationToken| async move {
            let t0 = Instant::now();
            let mut tick = tokio::time::interval(Duration::from_secs(5));
            cancel
                .run_until_cancelled(async {
                    loop {
                        tick.tick().await;
                        println!(
                            "{{\"t\":{},\"sent\":{},\"errors\":{},\"congestion\":{}}}",
                            t0.elapsed().as_secs(),
                            stats.successfully_sent.load(Ordering::Relaxed),
                            total_errors(&stats),
                            stats.transport_congestion_events.load(Ordering::Relaxed)
                        );
                    }
                })
                .await;
        })
        .build()
        .expect("client");
    eprintln!("ready, fanout {fanout}");
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    let b64 = base64::engine::general_purpose::STANDARD;
    let mut batch: Vec<Vec<u8>> = Vec::new();
    let mut last = Instant::now();
    loop {
        let next = tokio::time::timeout(Duration::from_millis(15), lines.next_line()).await;
        let done = match next {
            Ok(Ok(Some(l))) => {
                if let Ok(w) = b64.decode(l.trim()) { batch.push(w); }
                false
            }
            Ok(Ok(None)) | Ok(Err(_)) => true,
            Err(_) => false,
        };
        if !batch.is_empty() && (done || batch.len() >= 32 || last.elapsed() > Duration::from_millis(15)) {
            if let Err(e) = sender.send_transactions_in_batch(std::mem::take(&mut batch)).await { eprintln!("send: {e}"); }
            last = Instant::now();
        }
        if done { break; }
    }
    tokio::time::sleep(Duration::from_secs(3)).await;
    let _ = client.shutdown().await;
    cancel.cancel();
}
