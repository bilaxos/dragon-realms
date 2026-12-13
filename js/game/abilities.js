import * as THREE from 'three';

/**
 * The 9 catalog abilities ("ability" field in Dragons486.json — unused in the Unity package).
 * Each scales with dragon power through `pw`.
 */
export function useAbility(name, game) {
  const p = game.player;
  const fx = game.fx;
  const audio = game.audio;
  const hunters = game.director.list.filter((h) => h.alive);
  const pw = 1 + (p.power - 1) / 40;
  const glow = p.model.glow;
  const near = (r) => hunters.filter((h) => h.pos.distanceTo(p.pos) < r);

  switch (name) {
    case 'Gale Dash': {
      p.dash = 1.4;
      p.invuln = 1.4;
      audio.whoosh();
      fx.shockRing(p.pos.clone(), 0xbfefff, 14, 0.5, p.forward.clone());
      game.ui.toast('💨 Fırtına Atılışı!');
      break;
    }
    case 'Meteor Dive': {
      p.dash = 0.8;
      p.invuln = 1.0;
      audio.whoosh();
      setTimeout(() => {
        if (!game.running) return;
        fx.explosion(p.pos.clone(), 1.6, 0xff7a2a);
        fx.shockRing(p.pos.clone(), 0xffa040, 70, 0.6);
        audio.explosion(1.3);
        game.shake(0.8);
        for (const h of near(70)) {
          h.hurt(45 * pw, 'meteor');
          h.knock.add(h.pos.clone().sub(p.pos).normalize().multiplyScalar(60));
          h.stun = Math.max(h.stun, 1.2);
        }
      }, 800);
      game.ui.toast('☄️ Meteor Dalışı!');
      break;
    }
    case 'Star Pulse': {
      fx.shockRing(p.pos.clone(), glow, 85, 0.7);
      fx.shockRing(p.pos.clone(), 0xffffff, 60, 0.5);
      fx.sparkle(p.pos.clone(), glow, 80, 45, 2.5, 0.8);
      audio.shimmer();
      for (const h of near(85)) {
        h.hurt(35 * pw, 'pulse');
        h.knock.add(h.pos.clone().sub(p.pos).normalize().multiplyScalar(80));
      }
      game.ui.toast('✨ Yıldız Nabzı!');
      break;
    }
    case 'Tidal Veil': {
      p.shield = 6;
      p.shieldType = name;
      p.heal(p.maxHp * 0.3);
      audio.shield();
      game.ui.toast('🌊 Gelgit Peçesi: kalkan + can!');
      break;
    }
    case 'Magma Shield': {
      p.shield = 7;
      p.shieldType = name;
      audio.shield();
      fx.explosion(p.pos.clone(), 0.6, 0xff5a10);
      game.ui.toast('🛡️ Magma Kalkanı!');
      break;
    }
    case 'Solar Burst': {
      game.ui.flash('#fff6d0', 0.7);
      fx.sparkle(p.pos.clone(), 0xfff2a0, 120, 60, 3, 0.9);
      fx.shockRing(p.pos.clone(), 0xffe070, 120, 0.8);
      audio.shimmer();
      for (const h of near(160)) {
        h.stun = Math.max(h.stun, 4);
        h.hurt(15 * pw, 'solar');
      }
      game.ui.toast('☀️ Güneş Patlaması: avcılar sersemledi!');
      break;
    }
    case 'Thunder Call': {
      const targets = hunters
        .map((h) => ({ h, d: h.pos.distanceTo(p.pos) }))
        .filter((o) => o.d < 220)
        .sort((a, b) => a.d - b.d)
        .slice(0, 3 + Math.floor(p.power / 60));
      audio.thunder();
      game.shake(0.5);
      if (!targets.length) game.ui.toast('⚡ Menzilde avcı yok!');
      targets.forEach(({ h }, i) => {
        setTimeout(() => {
          if (!h.alive) return;
          const sky = h.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 30, 120, (Math.random() - 0.5) * 30));
          fx.lightning(sky, h.pos.clone(), 0xcfe8ff);
          fx.lightning(sky, h.pos.clone(), 0x9ac8ff);
          fx.explosion(h.pos.clone(), 0.6, 0xaad8ff);
          h.hurt(60 * pw, 'thunder');
          h.stun = Math.max(h.stun, 1.5);
        }, i * 160);
      });
      if (targets.length) game.ui.toast('⚡ Gök Gürültüsü!');
      break;
    }
    case 'Frost Breath': {
      const fwd = p.forward.clone();
      for (let i = 0; i < 70; i++) {
        const dir = fwd.clone().add(fx.rand(0.25)).normalize();
        fx.glow.emit(p.mouthWorld(), dir.multiplyScalar(70 + Math.random() * 40).add(p.vel), new THREE.Color(0xbff4ff), 3.5, 7, 1.0, 0, 1.5);
      }
      audio.whoosh();
      for (const h of hunters) {
        const to = h.pos.clone().sub(p.pos);
        const d = to.length();
        if (d < 140 && to.normalize().dot(fwd) > 0.8) {
          h.frozen = 5;
          h.hurt(20 * pw, 'frost');
        }
      }
      game.ui.toast('❄️ Ayaz Nefesi: avcılar dondu!');
      break;
    }
    case 'Phantom Cloak': {
      p.cloak = 6;
      audio.shimmer();
      fx.sparkle(p.pos.clone(), 0xd0b0ff, 60, 20, 2, 0.8);
      game.ui.toast('👻 Hayalet Pelerini: görünmezsin!');
      break;
    }
    default:
      game.ui.toast('Yetenek hazır değil');
  }
}
