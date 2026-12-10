import saddle from '../assets/rahla.jpg';
import Face from '../components/Face.jsx';
import { HASSAN_ON } from '../features.js';

export default function Home() {
  // while Hassan is off the card stays, but it is not a link
  const HassanCard = HASSAN_ON ? 'a' : 'div';
  return (
    <main className="page home">
      <header>
        <h1>بالحسانية</h1>
        <p>روبو يتكلم معاك، ولعبة الأمثال، ولعبة التصاور.</p>
      </header>

      <div className="products">
        {/* each product shows a piece of itself */}
        <HassanCard className={HASSAN_ON ? 'product hassan' : 'product hassan off'}
          href={HASSAN_ON ? '#/hassan' : undefined}>
          <Face />
          <h2>حسان <em className="beta" lang={HASSAN_ON ? 'en' : 'ar'}>{HASSAN_ON ? 'Beta' : 'قريبا'}</em> <span lang="en" dir="ltr">Hassan AI</span></h2>
          <p>روبو يسمعك ويرد عليك</p>
          <strong aria-disabled={!HASSAN_ON}>كلم حسان</strong>
        </HassanCard>

        <a className="product game" href="#/game">
          <div className="sample" aria-hidden="true">
            <span>خظّ الماء</span>
            <span className="blank"><b>ايجيك الطين</b></span>
          </div>
          <h2>لعبة الأمثال</h2>
          <p>كمل المثل، وحدك ولا مع صحابك</p>
          <strong>العب</strong>
        </a>

        <a className="product photo" href="#/photo">
          <figure>
            <img src={saddle} alt="" />
            {/* the photo's license asks for this credit */}
            <small lang="en" dir="ltr">Bertramz, CC BY-SA 3.0</small>
            {/* its name being typed, as in the game */}
            <span className="typed" aria-hidden="true"><span><b>راحلة</b><i /></span></span>
          </figure>
          <h2>حليلك ذ اسمو</h2>
          <p>اكتب اسم ذلي في الصورة</p>
          <strong>العب</strong>
        </a>
      </div>
    </main>
  );
}
