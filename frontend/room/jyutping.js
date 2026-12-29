import { getJyutpingList } from 'to-jyutping'

// Leave mixed-script phrases and punctuation intact even if the dictionary
// knows a Cantonese pronunciation for a Latin letter or number.
export function jyutping(text) {
  return getJyutpingList(text).map(([word, reading]) =>
    /\p{Script=Han}/u.test(word) ? [word, reading] : [word]
  )
}
