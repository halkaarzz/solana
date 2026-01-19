"use client";
import React, { useState, useEffect } from 'react';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { Keypair, SystemProgram, Transaction, PublicKey, ComputeBudgetProgram } from '@solana/web3.js';
import { MINT_SIZE, TOKEN_PROGRAM_ID, createInitializeMintInstruction, getMinimumBalanceForRentExemptMint, createAssociatedTokenAccountInstruction, getAssociatedTokenAddress, createMintToInstruction, createSetAuthorityInstruction, AuthorityType, createBurnInstruction, createFreezeAccountInstruction, createThawAccountInstruction } from '@solana/spl-token';
import * as mpl from '@metaplex-foundation/mpl-token-metadata';

export default function SolanaHubFinal() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const [activeTab, setActiveTab] = useState('manage');
  const [selectedToken, setSelectedToken] = useState<any>(null);
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [myTokens, setMyTokens] = useState<any[]>([]);
  const [frozenAddresses, setFrozenAddresses] = useState<{ [mint: string]: string[] }>({});
  const [inputAddr, setInputAddr] = useState('');
  const [actionAmount, setActionAmount] = useState('');
  const [showSuccess, setShowSuccess] = useState(false);
  const [lastMint, setLastMint] = useState('');

  useEffect(() => { setMounted(true); }, []);

  const fetchMyTokens = async () => {
    if (!publicKey) return;
    setLoading(true);
    try {
      const accounts = await connection.getParsedTokenAccountsByOwner(publicKey, { programId: TOKEN_PROGRAM_ID });
      const tokens = await Promise.all(accounts.value.map(async (account) => {
        const info = account.account.data.parsed.info;
        const mintAddr = new PublicKey(info.mint);
        const mintInfo = await connection.getParsedAccountInfo(mintAddr);
        const mintData:any = mintInfo.value?.data;
        const mintAuth = mintData?.parsed?.info?.mintAuthority;
        const freezeAuth = mintData?.parsed?.info?.freezeAuthority;
        let name = "Bilinmeyen"; let symbol = "???";
        try {
          const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
          const [metadataPDA] = PublicKey.findProgramAddressSync([Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), mintAddr.toBuffer()], METADATA_PROGRAM_ID);
          const metadataAccount = await mpl.Metadata.fromAccountAddress(connection, metadataPDA);
          name = metadataAccount.data.name.replace(/\0/g, '');
          symbol = metadataAccount.data.symbol.replace(/\0/g, '');
        } catch (e) {}
        return { mint: info.mint, amount: info.tokenAmount.uiAmount, ata: account.pubkey.toBase58(), name, symbol, isMintable: mintAuth !== null, isFreezable: freezeAuth !== null };
      }));
      setMyTokens(tokens.filter(t => t.amount > 0));
    } catch (err) { console.error(err); } finally { setLoading(false); }
  };

  useEffect(() => { if (activeTab === 'manage' && publicKey) fetchMyTokens(); }, [activeTab, publicKey]);

  const handleCreate = async (e: any) => {
    e.preventDefault();
    if (!publicKey) return alert('Cüzdan bağla!');
    setLoading(true);
    const f = new FormData(e.target);
    try {
      const mintKey = Keypair.generate();
      const lamports = await getMinimumBalanceForRentExemptMint(connection);
      const { blockhash } = await connection.getLatestBlockhash('confirmed');
      const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
      const [metaPDA] = PublicKey.findProgramAddressSync([Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), mintKey.publicKey.toBuffer()], METADATA_PROGRAM_ID);
      const tx = new Transaction({ recentBlockhash: blockhash, feePayer: publicKey }).add(
        ComputeBudgetProgram.setComputeUnitLimit({ units: 800000 }),
        SystemProgram.createAccount({ fromPubkey: publicKey, newAccountPubkey: mintKey.publicKey, space: MINT_SIZE, lamports, programId: TOKEN_PROGRAM_ID }),
        createInitializeMintInstruction(mintKey.publicKey, 9, publicKey, publicKey, TOKEN_PROGRAM_ID),
        mpl.createCreateMetadataAccountV3Instruction({ metadata: metaPDA, mint: mintKey.publicKey, mintAuthority: publicKey, payer: publicKey, updateAuthority: publicKey }, 
        { createMetadataAccountArgsV3: { data: { name: f.get('name') as string, symbol: f.get('symbol') as string, uri: f.get('uri') as string, sellerFeeBasisPoints: 0, creators: null, collection: null, uses: null }, isMutable: true, collectionDetails: null } })
      );
      const ata = await getAssociatedTokenAddress(mintKey.publicKey, publicKey);
      tx.add(createAssociatedTokenAccountInstruction(publicKey, ata, publicKey, mintKey.publicKey), createMintToInstruction(mintKey.publicKey, ata, publicKey, BigInt(f.get('supply') as string) * BigInt(1e9)));
      const sig = await sendTransaction(tx, connection, { signers: [mintKey], skipPreflight: true });
      await connection.confirmTransaction(sig, 'confirmed');
      setLastMint(mintKey.publicKey.toBase58()); setShowSuccess(true);
    } catch (err) { alert("Hata!"); } finally { setLoading(false); }
  };

  const handleMintBurn = async (mint: string, ata: string, type: 'mint' | 'burn') => {
    if (!actionAmount) return alert("Miktar gir!");
    setLoading(true);
    try {
      const ix = type === 'mint' 
        ? createMintToInstruction(new PublicKey(mint), new PublicKey(ata), publicKey!, BigInt(Number(actionAmount) * 1e9))
        : createBurnInstruction(new PublicKey(ata), new PublicKey(mint), publicKey!, BigInt(Number(actionAmount) * 1e9));
      const sig = await sendTransaction(new Transaction().add(ix), connection, { skipPreflight: true });
      await connection.confirmTransaction(sig, 'confirmed');
      alert("Başarılı! ✅"); setActionAmount(''); fetchMyTokens(); setSelectedToken(null);
    } catch (e) { alert("Hata!"); } finally { setLoading(false); }
  };

  const handleRevoke = async (mintAddr: string, type: 'Mint' | 'Freeze') => {
    if (!confirm(`${type} yetkisini kapatıyorsun!`)) return;
    setLoading(true);
    try {
      const authType = type === 'Mint' ? AuthorityType.MintTokens : AuthorityType.FreezeAccount;
      const tx = new Transaction().add(createSetAuthorityInstruction(new PublicKey(mintAddr), publicKey!, authType, null));
      const sig = await sendTransaction(tx, connection);
      await connection.confirmTransaction(sig, 'confirmed');
      alert("Yetki kapatıldı!"); fetchMyTokens(); setSelectedToken(null);
    } catch (e) { alert("Hata!"); } finally { setLoading(false); }
  };

  const handleSecurity = async (mint: string, action: 'freeze' | 'unfreeze', target: string) => {
    if (!target) return alert("Adres gir!");
    setLoading(true);
    try {
      const mintPub = new PublicKey(mint);
      const targetATA = await getAssociatedTokenAddress(mintPub, new PublicKey(target));
      const ix = action === 'freeze' ? createFreezeAccountInstruction(targetATA, mintPub, publicKey!) : createThawAccountInstruction(targetATA, mintPub, publicKey!);
      const sig = await sendTransaction(new Transaction().add(ix), connection, { skipPreflight: true });
      await connection.confirmTransaction(sig, 'confirmed');
      if (action === 'freeze') setFrozenAddresses(prev => ({ ...prev, [mint]: [...(prev[mint] || []), target] }));
      else setFrozenAddresses(prev => ({ ...prev, [mint]: (prev[mint] || []).filter(a => a !== target) }));
      alert("İşlem Başarılı! 🛡️"); setInputAddr('');
    } catch (e) { alert("Hata!"); } finally { setLoading(false); }
  };

  if (!mounted) return null;

  return (
    <div className="main-bg">
      <style>{`
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .main-bg { background: #000; color: #fff; min-height: 100vh; font-family: sans-serif; display: flex; flex-direction: column; align-items: center; }
        .header { width: 100%; display: flex; justify-content: space-between; align-items: center; padding: 15px 40px; border-bottom: 1px solid #111; background: rgba(0,0,0,0.8); backdrop-filter: blur(10px); z-index: 1000; position: sticky; top: 0; }
        .nav-btn { padding: 10px 20px; border: none; background: transparent; color: #71717a; cursor: pointer; font-weight: bold; border-radius: 10px; font-size: 12px; }
        .nav-btn.active { background: #a855f7; color: #fff; }
        .panel { background: #080808; border: 1px solid #1a1a1a; padding: 25px; border-radius: 25px; margin-bottom: 20px; width: 100%; max-width: 600px; }
        .input-f { background: #000; border: 1px solid #222; padding: 15px; border-radius: 14px; color: #fff; width: 100%; margin-top: 10px; outline: none; }
        .btn-mint { background: linear-gradient(135deg, #10b981 0%, #059669 100%); color: #fff; padding: 18px; border-radius: 15px; font-weight: 800; cursor: pointer; flex: 1; border: none; box-shadow: 0 4px 15px rgba(16, 185, 129, 0.2); }
        .btn-burn { background: linear-gradient(135deg, #f97316 0%, #dc2626 100%); color: #fff; padding: 18px; border-radius: 15px; font-weight: 800; cursor: pointer; flex: 1; border: none; box-shadow: 0 4px 15px rgba(220, 38, 38, 0.2); }
        .btn-p { background: #a855f7; color: #fff; border: none; padding: 18px; border-radius: 15px; font-weight: bold; cursor: pointer; width: 100%; }
        .badge { font-size: 10px; padding: 3px 8px; border-radius: 6px; font-weight: 800; }
        .badge-on { background: rgba(34, 197, 94, 0.1); color: #22c55e; border: 1px solid #22c55e44; }
      `}</style>

      <header className="header">
        <div style={{color:'#a855f7', fontWeight:'900', fontSize:'22px'}}>SOLANA HUB</div>
        <div style={{display:'flex', gap:'10px', background:'#111', padding:'5px', borderRadius:'12px'}}>
          <button onClick={() => {setActiveTab('create'); setSelectedToken(null);}} className={`nav-btn ${activeTab === 'create' ? 'active' : ''}`}>LAUNCHER</button>
          <button onClick={() => {setActiveTab('manage'); setSelectedToken(null);}} className={`nav-btn ${activeTab === 'manage' ? 'active' : ''}`}>MANAGER</button>
        </div>
        <WalletMultiButton />
      </header>

      <main style={{width:'100%', maxWidth:'600px', padding:'40px 20px'}}>
        {activeTab === 'create' ? (
          <div>
            <h1 style={{textAlign:'center', marginBottom:'30px', fontSize:'32px', fontWeight:'900'}}>Token <span style={{color:'#a855f7'}}>Creator</span></h1>
            <form onSubmit={handleCreate} className="panel">
              <div style={{display:'flex', gap:'15px'}}>
                <div style={{flex:1}}><label style={{fontSize:'10px', color:'#a855f7', fontWeight:'800'}}>AD</label><input name="name" required className="input-f"/></div>
                <div style={{flex:1}}><label style={{fontSize:'10px', color:'#a855f7', fontWeight:'800'}}>SEMBOL</label><input name="symbol" required className="input-f"/></div>
              </div>
              <div style={{marginTop:'15px'}}><label style={{fontSize:'10px', color:'#a855f7', fontWeight:'800'}}>ARZ</label><input name="supply" defaultValue="1000000000" className="input-f"/></div>
              <div style={{marginTop:'15px'}}><label style={{fontSize:'10px', color:'#a855f7', fontWeight:'800'}}>METADATA URL</label><input name="uri" placeholder="https://..." className="input-f"/></div>
              <button type="submit" disabled={loading} className="btn-p">{loading ? 'İŞLENİYOR...' : 'SİSTEMİ ATEŞLE'}</button>
            </form>
          </div>
        ) : selectedToken ? (
          <div>
            <button onClick={() => setSelectedToken(null)} style={{background:'none', border:'1px solid #333', color:'#fff', padding:'10px 15px', borderRadius:'10px', cursor:'pointer', marginBottom:'20px'}}>← LİSTEYE DÖN</button>
            <div className="panel" style={{textAlign:'center'}}>
              <h2 style={{fontSize:'32px'}}>{selectedToken.name} ({selectedToken.symbol})</h2>
              <div style={{display:'flex', justifyContent:'center', gap:'10px', marginTop:'10px'}}>
                <span className={`badge ${selectedToken.isMintable ? 'badge-on' : ''}`}>Mint: {selectedToken.isMintable ? 'On' : 'Off'}</span>
                <span className={`badge ${selectedToken.isFreezable ? 'badge-on' : ''}`}>Freeze: {selectedToken.isFreezable ? 'On' : 'Off'}</span>
              </div>
            </div>
            <div className="panel">
              <p style={{fontWeight:'900', color:'#a855f7', fontSize:'13px'}}>ARZ YÖNETİMİ</p>
              <input className="input-f" placeholder="Miktar..." value={actionAmount} onChange={(e) => setActionAmount(e.target.value)} />
              <div style={{display:'flex', gap:'10px', marginTop:'15px'}}>
                {selectedToken.isMintable && <button onClick={() => handleMintBurn(selectedToken.mint, selectedToken.ata, 'mint')} className="btn-mint">🪙 EK BAS</button>}
                <button onClick={() => handleMintBurn(selectedToken.mint, selectedToken.ata, 'burn')} className="btn-burn">🔥 ARZ YAK</button>
              </div>
            </div>
            <div className="panel">
              <p style={{fontWeight:'900', color:'#a855f7', fontSize:'13px'}}>YETKİ REVOKE</p>
              <div style={{display:'flex', gap:'10px', marginTop:'10px'}}>
                {selectedToken.isMintable && <button onClick={() => handleRevoke(selectedToken.mint, 'Mint')} style={{flex:1, background:'#111', border:'1px solid #3b0764', color:'#fff', padding:'12px', borderRadius:'12px', fontWeight:'bold', cursor:'pointer'}}>REVOKE MINT</button>}
                {selectedToken.isFreezable && <button onClick={() => handleRevoke(selectedToken.mint, 'Freeze')} style={{flex:1, background:'#111', border:'1px solid #3b0764', color:'#fff', padding:'12px', borderRadius:'12px', fontWeight:'bold', cursor:'pointer'}}>REVOKE FREEZE</button>}
              </div>
            </div>
            <div className="panel">
              <p style={{fontWeight:'900', color:'#a855f7', fontSize:'13px', marginBottom:'10px'}}>GÜVENLİK (BLACKLIST)</p>
              <input className="input-f" placeholder="Adres..." value={inputAddr} onChange={(e) => setInputAddr(e.target.value)} />
              <div style={{display:'flex', gap:'10px', marginTop:'10px'}}>
                <button onClick={() => handleSecurity(selectedToken.mint, 'freeze', inputAddr)} className="btn-p" style={{flex:1, marginTop:0}}>DONDUR</button>
                <button onClick={() => handleSecurity(selectedToken.mint, 'unfreeze', inputAddr)} className="btn-p" style={{flex:1, background:'#222', marginTop:0}}>WHITELIST</button>
              </div>
            </div>
          </div>
        ) : (
          <div>
            <h2 style={{textAlign:'center', marginBottom:'30px', fontWeight:'900', fontSize:'32px'}}>Varlıkların</h2>
            {myTokens.map((t, i) => (
              <div key={i} style={{background:'#080808', border:'1px solid #1a1a1a', padding:'25px', borderRadius:'25px', cursor:'pointer', marginBottom:'20px'}} onClick={() => setSelectedToken(t)}>
                <div style={{display:'flex', justifyContent:'space-between', alignItems:'center'}}>
                  <div><h3 style={{fontSize:'18px'}}>{t.name} ({t.symbol})</h3><p style={{fontSize:'10px', color:'#52525b'}}>{t.mint.substring(0,35)}...</p></div>
                  <p style={{fontSize:'20px', fontWeight:'900', color:'#a855f7'}}>{t.amount.toLocaleString()}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      {showSuccess && (
        <div style={{position:'fixed', inset:0, background:'rgba(0,0,0,0.95)', display:'flex', justifyContent:'center', alignItems:'center', zIndex:2000, backdropFilter:'blur(10px)'}}>
          <div style={{background:'#0a0a0a', padding:'40px', borderRadius:'35px', border:'1px solid #3b0764', textAlign:'center', width:'420px'}}>
            <h2 style={{fontSize:'28px', marginBottom:'20px'}}>🚀 Token Fırlatıldı!</h2>
            <div style={{background:'#111', padding:'15px', borderRadius:'15px', border:'1px solid #222', wordBreak:'break-all', fontSize:'12px', color:'#4ade80', marginBottom:'25px'}}>{lastMint}</div>
            <button onClick={() => {setShowSuccess(false); setActiveTab('manage');}} className="btn-p">YÖNETİME GEÇ</button>
          </div>
        </div>
      )}
    </div>
  );
}
