/** Единственный набор редактируемых контактов и юридических ссылок сайта. */
export interface SiteSettingsDto {
  administratorName: string | null;
  homePhotoUrl: string | null;
  administratorPhotoUrl: string | null;
  hallPhotoUrl: string | null;
  playroomPhotoUrl: string | null;
  animationPhotoUrl: string | null;
  bubblePhotoUrl: string | null;
  paperPhotoUrl: string | null;
  discoPhotoUrl: string | null;
  tablePhotoUrl: string | null;
  balloonsPhotoUrl: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  workingHours: string | null;
  vkUrl: string | null;
  telegramUrl: string | null;
  whatsappUrl: string | null;
  legalName: string | null;
  inn: string | null;
  privacyPolicyUrl: string | null;
  cookiePolicyUrl: string | null;
  updatedAt: string;
}
