// The key and plaintext exist only in this page's memory.
const encoder = new TextEncoder()
const idPattern = /^[0-9a-f]{32}$/
const endpoint = '/api/capsules'

function toBase64(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x4000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x4000))
  }
  return btoa(binary)
}
const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0))

function check(pass) {
  if (!globalThis.crypto?.subtle) throw Error('请从本机地址或 HTTPS 页面打开，才能使用加密功能。')
  if (typeof pass !== 'string' || !pass.trim()) throw Error('请输入开信口令。')
}

async function derive(pass, salt, usage) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(pass), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
    key, { name: 'AES-GCM', length: 256 }, false, [usage]
  )
}

async function request(path, options) {
  let response
  try {
    response = await fetch(path, { cache: 'no-store', redirect: 'error', ...options })
  } catch {
    throw Error('无法连接时间胶囊服务，请检查连接后重试。')
  }
  if (response.status === 204) return null
  if (response.status === 507) throw Error('存储空间已满，请联系管理员。')
  if (response.status === 404) throw Error('找不到这封信，请核对开信链接。')
  if (response.status === 413) throw Error('图片过大，请换张小一点的图。')
  if (response.status === 429) throw Error('操作太频繁，请稍后重试。')
  if (!response.ok) throw Error('时间胶囊服务暂时不可用，请稍后重试。')
  try {
    return await response.json()
  } catch {
    throw Error('服务返回的数据不完整，请重试。')
  }
}

const hex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
export async function remove(id,token) {
 if(!idPattern.test(id)||!/^[0-9a-f]{64}$/.test(token)) throw Error('无效的删除凭证')
 return request(endpoint+'/'+id,{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})})
}
export async function save(payload, pass) {
  check(pass)
  const token = hex(crypto.getRandomValues(new Uint8Array(32)))
  const deleteHash = hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(token))))
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  let cipher
  try {
    const bytes = encoder.encode(JSON.stringify({...payload,token}))
    const key = await derive(pass, salt, 'encrypt')
    cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes))
  } catch {
    throw Error('加密失败，信件尚未发送。请换用新版浏览器。')
  }
  if (cipher.length > 3 * 1024 * 1024) throw Error('信件过大，请换张小一点的图。')
  const result = await request(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deleteHash, iv: toBase64(iv), salt: toBase64(salt), cipher: toBase64(cipher) })
  })
  if (!idPattern.test(result?.id)) throw Error('未收到有效开信链接，请重试。')
  return result.id
}

export async function open(id, pass) {
  check(pass)
  if (!idPattern.test(id)) throw Error('开信链接无效，请核对地址。')
  return decryptRecord(await request(endpoint + '/' + id),pass)
}
export async function decryptRecord(record,pass){
  check(pass)
  try {
    const key = await derive(pass, fromBase64(record.salt), 'decrypt')
    const bytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(record.iv) }, key, fromBase64(record.cipher)
    )
    const {token,...data}=JSON.parse(new TextDecoder().decode(bytes))
    if(token) Object.defineProperty(data,'token',{value:token})
    return data
  } catch {
    throw Error('口令不正确或信件已损坏，请核对后重试。')
  }
}

export function validTarget(url) {
  try {
    const u = new URL(url)
    const host = u.hostname.replace(/\.+$/, '')
    return u.protocol === 'https:' && !u.username && !u.password && !!host &&
      !/(^|\.)localhost$|^127\.|^0\.0\.0\.0$|^\[::1?\]$|^\[::ffff:7f[0-9a-f]{2}:/.test(host)
  } catch {
    return false
  }
}

// A single NFC Forum URI record. The long form has a 4-byte big-endian length.
export function ndef(url) {
  let u
  try { u = new URL(url) } catch { throw Error('链接格式无效。') }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw Error('请使用网页链接。')
  const suffix = encoder.encode(u.href.slice(u.protocol.length + 2))
  const size = 1 + suffix.length
  const header = size <= 255 ? [0xd1, 1, size] : [0xc1, 1, size >>> 24, size >>> 16, size >>> 8, size]
  const message = new Uint8Array(header.length + 1 + size)
  message.set([...header, 0x55, u.protocol === 'https:' ? 4 : 3])
  message.set(suffix, header.length + 2)
  return message
}

export async function writeTag(url, signal) {
  if (!validTarget(url)) throw Error('请先将服务部署到手机可以访问的 HTTPS 地址。')
  if (!globalThis.NDEFReader) throw Error('浏览器不支持写卡，请复制链接并用 NFC 写卡工具写入网址。')
  try {
    const reader = new NDEFReader()
    await reader.write({ records: [{ recordType: 'url', data: new URL(url).href }] },
      { overwrite: false, signal })
  } catch (error) {
    if (signal?.aborted || error.name === 'AbortError') throw Error('已取消写卡。')
    if (error.name === 'NotAllowedError') throw Error('未获得 NFC 权限，请允许写卡后重试。')
    throw Error('写卡失败，请开启 NFC 并将空白可写卡贴近手机。')
  }
}
